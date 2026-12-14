use std::collections::BTreeMap;
use std::path::Path;
use std::sync::{Arc, Mutex};

use chrono::{Local, SecondsFormat};

use crate::fsx::{atomic, winpath};
use crate::model::{
    WorkspaceFile, WorkspaceInfo, WorkspaceSettings, WorkspaceSettingsPatch,
    WORKSPACE_SCHEMA_VERSION,
};

use super::app_state::{self, AppStateInner};
use super::error::StorageError;
use super::fs_repo;
use super::Storage;

const META_DIR: &str = ".sujian";
const WORKSPACE_FILE: &str = "workspace.json";
const DEFAULT_NOTEBOOK_NAME: &str = "我的笔记本";
const DEFAULT_SECTION_NAME: &str = "默认分区";
const DEFAULT_PAGE_TITLE: &str = "未命名";

/// Serializes workspace attachment so React StrictMode's double effect and
/// concurrent open commands cannot initialize the same index twice.
static WORKSPACE_OPEN_LOCK: Mutex<()> = Mutex::new(());

pub fn now_iso() -> String {
    Local::now().to_rfc3339_opts(SecondsFormat::Millis, false)
}

fn folder_name(root: &Path) -> String {
    root.file_name()
        .map(|name| name.to_string_lossy().to_string())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| "未命名工作区".to_string())
}

fn workspace_name(name: Option<String>, root: &Path) -> String {
    let trimmed = name
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());
    let fallback = folder_name(root);
    let chosen = trimmed.unwrap_or(fallback);
    chosen.chars().take(120).collect()
}

fn optional_setting(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn ensure_layout(meta: &Path) -> Result<(), StorageError> {
    for sub in ["assets", "history", "trash"] {
        let dir = meta.join(sub);
        std::fs::create_dir_all(&dir).map_err(|err| StorageError::io(Some(dir.as_path()), &err))?;
    }
    Ok(())
}

fn attach_workspace(
    inner: &AppStateInner,
    root: &Path,
    info: &WorkspaceInfo,
) -> Result<(), StorageError> {
    let _open = WORKSPACE_OPEN_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Ok(current) = app_state::current(inner) {
        if current.root() == root {
            if let Err(err) = app_state::add_recent(inner, &info.path, &info.name) {
                eprintln!("sujian: workspace reopened but recent list was not updated: {err}");
            }
            return Ok(());
        }
    }
    let storage = Storage::open(root.to_path_buf())?;
    app_state::set_current(inner, Arc::new(storage));
    if let Err(err) = app_state::add_recent(inner, &info.path, &info.name) {
        eprintln!("sujian: workspace opened but recent list was not updated: {err}");
    }
    Ok(())
}

/// Removes a folder that was created by the starter-content seeding.
///
/// Only paths returned by `create_notebook` / `create_section` are passed in,
/// so this never touches a pre-existing node.
fn discard_starter_dir(storage: &Storage, rel_path: &str) {
    if let Ok(path) = storage.resolve(rel_path) {
        if path.is_dir() {
            let _ = std::fs::remove_dir_all(&path);
        }
    }
}

/// Gives a newly initialized workspace a usable starting point: one notebook,
/// one section and one page, then remembers the page so the editor opens it.
///
/// Workspaces that already contain notebooks are left untouched, so opening an
/// existing folder never adds unexpected content. The created nodes are normal
/// nodes and can be renamed or deleted like any other.
fn seed_default_tree(storage: &Storage) -> Result<Option<WorkspaceSettings>, StorageError> {
    if !fs_repo::read_tree(storage)?.is_empty() {
        return Ok(None);
    }

    let notebook = fs_repo::create_notebook(storage, DEFAULT_NOTEBOOK_NAME)?;
    let section = match fs_repo::create_section(storage, &notebook.rel_path, DEFAULT_SECTION_NAME) {
        Ok(section) => section,
        Err(err) => {
            discard_starter_dir(storage, &notebook.rel_path);
            return Err(err);
        }
    };
    let page = match fs_repo::create_page(storage, &section.rel_path, Some(DEFAULT_PAGE_TITLE)) {
        Ok(page) => page,
        Err(err) => {
            discard_starter_dir(storage, &notebook.rel_path);
            return Err(err);
        }
    };

    let patch = WorkspaceSettingsPatch {
        last_open_page: Some(page.rel_path.clone()),
        selected_path: Some(page.rel_path),
        expanded_paths: Some(vec![notebook.rel_path, section.rel_path]),
        ..Default::default()
    };
    update_settings(storage, &patch).map(Some)
}

/// Creates .sujian with workspace.json and the runtime folders.
fn initialize(
    inner: &AppStateInner,
    root: &Path,
    name: Option<String>,
) -> Result<WorkspaceInfo, StorageError> {
    let display = winpath::display_path(root);
    let meta = root.join(META_DIR);

    winpath::assert_writable(root)?;

    if let Err(err) = std::fs::create_dir_all(&meta) {
        return Err(StorageError::io(Some(meta.as_path()), &err));
    }
    winpath::hide_directory(&meta);

    let timestamp = now_iso();
    let workspace = WorkspaceFile {
        schema_version: WORKSPACE_SCHEMA_VERSION,
        id: ulid::Ulid::new().to_string(),
        name: workspace_name(name, root),
        created: timestamp.clone(),
        updated: timestamp,
        settings: Default::default(),
        extra: BTreeMap::new(),
    };

    let prepared = ensure_layout(&meta).and_then(|()| {
        let bytes = serde_json::to_vec_pretty(&workspace).map_err(|err| {
            StorageError::internal(format!("failed to serialize workspace metadata: {err}"))
        })?;
        atomic::write_atomic(&meta.join(WORKSPACE_FILE), &bytes)
    });

    if let Err(err) = prepared {
        let _ = std::fs::remove_dir_all(&meta);
        return Err(err);
    }

    let mut info = WorkspaceInfo {
        path: display,
        name: workspace.name,
        id: workspace.id,
        created_at: workspace.created,
        settings: workspace.settings,
    };

    attach_workspace(inner, root, &info)?;
    if let Ok(storage) = app_state::current(inner) {
        match seed_default_tree(&storage) {
            Ok(Some(settings)) => info.settings = settings,
            Ok(None) => {}
            Err(err) => eprintln!("sujian: failed to create starter notes: {err}"),
        }
    }
    Ok(info)
}

pub fn create(
    inner: &AppStateInner,
    raw_path: &str,
    name: Option<String>,
) -> Result<WorkspaceInfo, StorageError> {
    let root = winpath::normalize_root(raw_path)?;
    let meta = root.join(META_DIR);
    if meta.exists() {
        return Err(StorageError::already_exists(winpath::display_path(&root)));
    }
    initialize(inner, &root, name)
}

/// Opens a workspace folder, initializing .sujian on first use.
pub fn open(inner: &AppStateInner, raw_path: &str) -> Result<WorkspaceInfo, StorageError> {
    let root = winpath::normalize_root(raw_path)?;
    let display = winpath::display_path(&root);
    let meta = root.join(META_DIR);
    let workspace_path = meta.join(WORKSPACE_FILE);

    if !meta.exists() {
        return initialize(inner, &root, None);
    }

    let text = match std::fs::read_to_string(&workspace_path) {
        Ok(text) => text,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return Err(StorageError::not_found(
                display,
                "workspace metadata (.sujian/workspace.json) does not exist",
            ));
        }
        Err(err) => return Err(StorageError::io(Some(workspace_path.as_path()), &err)),
    };

    let mut workspace = serde_json::from_str::<WorkspaceFile>(&text).map_err(|err| {
        StorageError::parse_error(display.clone(), format!("invalid workspace.json: {err}"))
    })?;

    if workspace.schema_version > WORKSPACE_SCHEMA_VERSION {
        return Err(StorageError::version_too_new(
            display,
            workspace.schema_version,
        ));
    }

    if workspace.name.trim().is_empty() {
        workspace.name = folder_name(&root);
    }

    if let Err(err) = ensure_layout(&meta) {
        eprintln!("sujian: failed to repair workspace folders: {err}");
    }

    winpath::hide_directory(&meta);

    let info = WorkspaceInfo {
        path: display,
        name: workspace.name,
        id: workspace.id,
        created_at: workspace.created,
        settings: workspace.settings.clone(),
    };

    attach_workspace(inner, &root, &info)?;
    Ok(info)
}

/// Merges a partial settings patch into workspace.json.
///
/// Unknown workspace fields and unknown settings fields survive the round trip
/// because both structs flatten their extras.
pub fn update_settings(
    storage: &Storage,
    patch: &WorkspaceSettingsPatch,
) -> Result<WorkspaceSettings, StorageError> {
    let _write = storage.write_guard();
    let meta = storage.root().join(META_DIR);
    let path = meta.join(WORKSPACE_FILE);
    let display = winpath::display_path(storage.root());
    let text = std::fs::read_to_string(&path).map_err(|err| {
        if err.kind() == std::io::ErrorKind::NotFound {
            StorageError::not_found(
                display.clone(),
                "workspace metadata (.sujian/workspace.json) does not exist",
            )
        } else {
            StorageError::io(Some(path.as_path()), &err)
        }
    })?;
    let mut workspace = serde_json::from_str::<WorkspaceFile>(&text).map_err(|err| {
        StorageError::parse_error(display.clone(), format!("invalid workspace.json: {err}"))
    })?;

    if workspace.schema_version > WORKSPACE_SCHEMA_VERSION {
        return Err(StorageError::version_too_new(
            display,
            workspace.schema_version,
        ));
    }

    if let Some(theme) = patch.theme.as_deref() {
        if matches!(
            theme,
            "plain" | "ink" | "paper" | "system" | "light" | "dark"
        ) {
            workspace.settings.theme = theme.to_string();
        }
    }
    if let Some(size) = patch.editor_font_size {
        workspace.settings.editor_font_size = size.clamp(14, 20);
    }
    if let Some(color) = patch.accent_color.as_deref() {
        let trimmed = color.trim();
        let valid = trimmed.len() == 7
            && trimmed.starts_with('#')
            && trimmed[1..].chars().all(|ch| ch.is_ascii_hexdigit());
        if valid {
            workspace.settings.accent_color = trimmed.to_ascii_lowercase();
        }
    }
    if let Some(font) = patch.reading_font.as_deref() {
        if matches!(font, "system" | "serif" | "song" | "mono") {
            workspace.settings.reading_font = font.to_string();
        }
    }
    if let Some(width) = patch.editor_line_width {
        workspace.settings.editor_line_width = width.clamp(640, 900);
    }
    if let Some(width) = patch.page_width.as_deref() {
        if matches!(width, "standard" | "wide") {
            workspace.settings.page_width = width.to_string();
        }
    }
    if let Some(preset) = patch.page_background.as_deref() {
        if matches!(
            preset,
            "none"
                | "ruled"
                | "letter"
                | "grid"
                | "grid-lg"
                | "dots"
                | "vert"
                | "kraft"
                | "rice"
                | "linen"
                | "aged"
                | "mist"
                | "dusk"
                | "custom"
        ) {
            workspace.settings.page_background = preset.to_string();
        }
    }
    if let Some(tint) = patch.page_background_tint.as_deref() {
        if matches!(tint, "auto" | "paper" | "warm" | "grey" | "cool" | "kraft") {
            workspace.settings.page_background_tint = tint.to_string();
        }
    }
    if let Some(strength) = patch.page_background_strength {
        workspace.settings.page_background_strength = strength.clamp(8, 60);
    }
    if let Some(gap) = patch.page_background_gap {
        if gap.is_finite() {
            // 只接受三档行距，避免前端传入任意值后难以复现。
            workspace.settings.page_background_gap = if (gap - 0.8).abs() < 0.1 {
                0.8
            } else if (gap - 1.3).abs() < 0.1 {
                1.3
            } else {
                1.0
            };
        }
    }
    if let Some(scope) = patch.page_background_scope.as_deref() {
        if matches!(scope, "full" | "sheet") {
            workspace.settings.page_background_scope = scope.to_string();
        }
    }
    if let Some(image) = patch.page_background_image.as_deref() {
        let trimmed = image.trim();
        // 自定义图片只能来自工作区 assets，拒绝绝对路径与父目录跳转。
        let valid = trimmed.is_empty()
            || (trimmed.starts_with(".sujian/assets/")
                && !trimmed.contains("..")
                && !trimmed.contains('\\'));
        if valid {
            workspace.settings.page_background_image = trimmed.to_string();
        }
    }
    if let Some(height) = patch.editor_line_height {
        if height.is_finite() {
            workspace.settings.editor_line_height = height.clamp(1.4, 2.0);
        }
    }
    if let Some(density) = patch.ui_density.as_deref() {
        if matches!(density, "compact" | "comfortable") {
            workspace.settings.ui_density = density.to_string();
        }
    }
    if let Some(radius) = patch.corner_radius {
        workspace.settings.corner_radius = radius.min(16);
    }
    if let Some(delay) = patch.auto_save_delay_ms {
        workspace.settings.auto_save_delay_ms = delay.clamp(400, 5000);
    }
    if let Some(value) = patch.default_notebook_id.as_deref() {
        workspace.settings.default_notebook_id = optional_setting(value);
    }
    if let Some(value) = patch.last_open_page.as_deref() {
        workspace.settings.last_open_page = optional_setting(value);
    }
    if let Some(value) = patch.selected_path.as_deref() {
        workspace.settings.selected_path = optional_setting(value);
    }
    if let Some(width) = patch.sidebar_width {
        workspace.settings.sidebar_width = Some(width.clamp(200, 560));
    }
    if let Some(width) = patch.inspector_width {
        workspace.settings.inspector_width = Some(width.clamp(220, 520));
    }
    if let Some(collapsed) = patch.section_sidebar_collapsed {
        workspace.settings.section_sidebar_collapsed = collapsed;
    }
    if let Some(paths) = patch.expanded_paths.as_ref() {
        let mut seen = std::collections::BTreeSet::new();
        let mut cleaned = Vec::new();
        for value in paths {
            let trimmed = value.trim();
            if trimmed.is_empty() || !seen.insert(trimmed.to_string()) {
                continue;
            }
            cleaned.push(trimmed.to_string());
            if cleaned.len() >= 2000 {
                break;
            }
        }
        workspace.settings.expanded_paths = cleaned;
    }

    workspace.updated = now_iso();
    let bytes = serde_json::to_vec_pretty(&workspace).map_err(|err| {
        StorageError::internal(format!("failed to serialize workspace metadata: {err}"))
    })?;
    atomic::write_atomic(&path, &bytes)?;
    Ok(workspace.settings)
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use tempfile::TempDir;

    use super::{create, open, update_settings};
    use crate::model::{NodeKind, WorkspaceSettingsPatch};
    use crate::storage::app_state::{self, AppState};
    use crate::storage::error::ErrorCode;
    use crate::storage::fs_repo;
    use crate::storage::Storage;

    fn workspace_folder(temp: &TempDir, name: &str) -> PathBuf {
        let folder = temp.path().join(name);
        std::fs::create_dir(&folder).expect("create workspace folder");
        folder
    }

    #[test]
    fn creates_workspace_with_metadata_and_reopens_it() {
        let temp = TempDir::new().expect("temp dir");
        let folder = workspace_folder(&temp, "我的笔记");
        let inner = AppState::init(temp.path().join("config"))
            .expect("app state")
            .shared();

        let created = create(
            &inner,
            folder.to_str().expect("utf8"),
            Some("写作".to_string()),
        )
        .expect("create workspace");
        assert_eq!(created.name, "写作");
        assert!(!created.settings.section_sidebar_collapsed);
        assert!(folder.join(".sujian").join("workspace.json").is_file());
        assert!(folder.join(".sujian").join("assets").is_dir());
        assert!(folder.join(".sujian").join("history").is_dir());
        assert!(folder.join(".sujian").join("trash").is_dir());
        assert!(folder.join(".sujian").join("index.db").is_file());
        assert!(app_state::current(&inner).is_ok());

        let reopened = open(&inner, folder.to_str().expect("utf8")).expect("open workspace");
        assert_eq!(reopened.id, created.id);
        assert_eq!(reopened.path, created.path);

        let state = app_state::view(&inner).expect("view state");
        assert_eq!(state.recent_workspaces.len(), 1);
        assert_eq!(state.last_workspace.as_deref(), Some(created.path.as_str()));

        let duplicate =
            create(&inner, folder.to_str().expect("utf8"), None).expect_err("duplicate");
        assert_eq!(duplicate.code, ErrorCode::AlreadyExists);
    }

    #[test]
    fn creates_starter_notebook_section_and_page() {
        let temp = TempDir::new().expect("temp dir");
        let folder = workspace_folder(&temp, "第一次使用");
        let inner = AppState::init(temp.path().join("config"))
            .expect("app state")
            .shared();

        let created =
            create(&inner, folder.to_str().expect("utf8"), None).expect("create workspace");
        let storage = app_state::current(&inner).expect("current storage");
        let tree = fs_repo::read_tree(&storage).expect("read tree");

        assert_eq!(tree.len(), 1);
        let notebook = &tree[0];
        assert_eq!(notebook.name, "我的笔记本");
        assert_eq!(notebook.sections.len(), 1);
        let section = &notebook.sections[0];
        assert_eq!(section.name, "默认分区");
        assert_eq!(section.pages.len(), 1);
        let page = &section.pages[0];
        assert_eq!(page.title, "未命名");
        assert_eq!(
            created.settings.selected_path.as_deref(),
            Some(page.rel_path.as_str())
        );
        assert_eq!(
            created.settings.last_open_page.as_deref(),
            Some(page.rel_path.as_str())
        );
        assert!(created.settings.expanded_paths.contains(&notebook.rel_path));
        assert!(created.settings.expanded_paths.contains(&section.rel_path));

        // Reopening an existing workspace must not add a second copy.
        open(&inner, folder.to_str().expect("utf8")).expect("reopen workspace");
        let storage = app_state::current(&inner).expect("current storage");
        assert_eq!(fs_repo::read_tree(&storage).expect("read tree").len(), 1);
    }

    #[test]
    fn starter_content_can_be_deleted_and_is_not_recreated_on_reopen() {
        let temp = TempDir::new().expect("temp dir");
        let folder = workspace_folder(&temp, "删除默认内容");
        let inner = AppState::init(temp.path().join("config"))
            .expect("app state")
            .shared();

        create(&inner, folder.to_str().expect("utf8"), None).expect("create workspace");
        let storage = app_state::current(&inner).expect("current storage");
        fs_repo::delete_node(&storage, "我的笔记本", NodeKind::Notebook)
            .expect("delete starter notebook");
        assert!(fs_repo::read_tree(&storage).expect("read tree").is_empty());

        open(&inner, folder.to_str().expect("utf8")).expect("reopen workspace");
        let storage = app_state::current(&inner).expect("current storage");
        assert!(fs_repo::read_tree(&storage).expect("read tree").is_empty());
    }

    #[test]
    fn opening_a_plain_folder_initializes_it() {
        let temp = TempDir::new().expect("temp dir");
        let folder = workspace_folder(&temp, "空目录");
        let inner = AppState::init(temp.path().join("config"))
            .expect("app state")
            .shared();

        let info = open(&inner, folder.to_str().expect("utf8")).expect("initialize on open");
        assert_eq!(info.name, "空目录");
        assert!(folder.join(".sujian").join("workspace.json").is_file());
        assert!(folder.join(".sujian").join("index.db").is_file());
        assert!(app_state::current(&inner).is_ok());

        let storage = app_state::current(&inner).expect("current storage");
        let tree = fs_repo::read_tree(&storage).expect("read tree");
        assert_eq!(tree.len(), 1);
        assert_eq!(tree[0].name, "我的笔记本");
        assert_eq!(tree[0].sections[0].pages.len(), 1);
        assert!(info.settings.selected_path.is_some());
    }

    #[test]
    fn create_uses_folder_name_when_name_is_blank() {
        let temp = TempDir::new().expect("temp dir");
        let folder = workspace_folder(&temp, "未命名测试");
        let inner = AppState::init(temp.path().join("config"))
            .expect("app state")
            .shared();

        let created = create(
            &inner,
            folder.to_str().expect("utf8"),
            Some("   ".to_string()),
        )
        .expect("create workspace");
        assert_eq!(created.name, "未命名测试");
    }

    #[test]
    fn settings_patch_clamps_widths_and_persists_tree_state() {
        let temp = TempDir::new().expect("temp dir");
        let folder = workspace_folder(&temp, "状态测试");
        let inner = AppState::init(temp.path().join("config"))
            .expect("app state")
            .shared();
        create(
            &inner,
            folder.to_str().expect("utf8"),
            Some("状态".to_string()),
        )
        .expect("create workspace");
        let storage = Storage::open(folder.clone()).expect("open storage");

        let patch = WorkspaceSettingsPatch {
            theme: Some("ink".to_string()),
            accent_color: Some("#8A5A4A".to_string()),
            reading_font: Some("serif".to_string()),
            editor_font_size: Some(18),
            editor_line_width: Some(800),
            page_width: Some("wide".to_string()),
            page_background: Some("grid".to_string()),
            page_background_tint: Some("warm".to_string()),
            page_background_strength: Some(99),
            page_background_gap: Some(1.3),
            page_background_scope: Some("sheet".to_string()),
            page_background_image: Some(
                ".sujian/assets/paper-background/images/paper.png".to_string(),
            ),
            editor_line_height: Some(1.8),
            ui_density: Some("compact".to_string()),
            corner_radius: Some(8),
            expanded_paths: Some(vec![
                "工作".to_string(),
                "工作".to_string(),
                "工作/项目".to_string(),
                "  ".to_string(),
            ]),
            selected_path: Some("工作/项目".to_string()),
            last_open_page: Some(String::new()),
            sidebar_width: Some(9_999),
            inspector_width: Some(1),
            section_sidebar_collapsed: Some(true),
            ..Default::default()
        };
        let settings = update_settings(&storage, &patch).expect("update settings");
        assert_eq!(settings.sidebar_width, Some(560));
        assert_eq!(settings.inspector_width, Some(220));
        assert!(settings.section_sidebar_collapsed);
        assert_eq!(settings.selected_path.as_deref(), Some("工作/项目"));
        assert_eq!(settings.last_open_page, None);
        assert_eq!(settings.expanded_paths, vec!["工作", "工作/项目"]);
        assert_eq!(settings.theme, "ink");
        assert_eq!(settings.accent_color, "#8a5a4a");
        assert_eq!(settings.reading_font, "serif");
        assert_eq!(settings.editor_font_size, 18);
        assert_eq!(settings.editor_line_width, 800);
        assert_eq!(settings.page_width, "wide");
        assert_eq!(settings.page_background, "grid");
        assert_eq!(settings.page_background_tint, "warm");
        assert_eq!(settings.page_background_strength, 60);
        assert!((settings.page_background_gap - 1.3).abs() < f32::EPSILON);
        assert_eq!(settings.page_background_scope, "sheet");
        assert_eq!(
            settings.page_background_image,
            ".sujian/assets/paper-background/images/paper.png"
        );
        assert!((settings.editor_line_height - 1.8).abs() < f32::EPSILON);
        assert_eq!(settings.ui_density, "compact");
        assert_eq!(settings.corner_radius, 8);

        let reopened = open(&inner, folder.to_str().expect("utf8")).expect("reopen");
        assert_eq!(reopened.settings.sidebar_width, Some(560));
        assert_eq!(reopened.settings.expanded_paths, vec!["工作", "工作/项目"]);
        assert_eq!(reopened.settings.theme, "ink");
        assert_eq!(reopened.settings.accent_color, "#8a5a4a");
        assert_eq!(reopened.settings.reading_font, "serif");
        assert_eq!(reopened.settings.editor_font_size, 18);
        assert_eq!(reopened.settings.editor_line_width, 800);
        assert_eq!(reopened.settings.page_width, "wide");
        assert_eq!(reopened.settings.page_background, "grid");
        assert_eq!(reopened.settings.page_background_strength, 60);
        assert_eq!(reopened.settings.page_background_scope, "sheet");
        assert_eq!(reopened.settings.ui_density, "compact");
        assert_eq!(reopened.settings.corner_radius, 8);

        let invalid = WorkspaceSettingsPatch {
            page_width: Some("full".to_string()),
            page_background: Some("plaid".to_string()),
            page_background_tint: Some("neon".to_string()),
            page_background_scope: Some("window".to_string()),
            page_background_image: Some("../outside.png".to_string()),
            ..Default::default()
        };
        let settings = update_settings(&storage, &invalid).expect("update settings");
        assert_eq!(settings.page_width, "wide");
        assert_eq!(settings.page_background, "grid");
        assert_eq!(settings.page_background_tint, "warm");
        assert_eq!(settings.page_background_scope, "sheet");
        assert_eq!(
            settings.page_background_image,
            ".sujian/assets/paper-background/images/paper.png"
        );
        assert!(reopened.settings.section_sidebar_collapsed);
    }
}
