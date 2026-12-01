use std::collections::BTreeMap;
use std::path::Path;

use chrono::{Local, SecondsFormat};

use crate::fsx::{atomic, winpath};
use crate::model::{WorkspaceFile, WorkspaceInfo, WORKSPACE_SCHEMA_VERSION};

use super::app_state::{self, AppStateInner};
use super::error::StorageError;

const META_DIR: &str = ".sujian";
const WORKSPACE_FILE: &str = "workspace.json";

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

fn ensure_layout(meta: &Path) -> Result<(), StorageError> {
    for sub in ["assets", "history", "trash"] {
        let dir = meta.join(sub);
        std::fs::create_dir_all(&dir).map_err(|err| StorageError::io(Some(dir.as_path()), &err))?;
    }
    Ok(())
}

pub fn create(
    inner: &AppStateInner,
    raw_path: &str,
    name: Option<String>,
) -> Result<WorkspaceInfo, StorageError> {
    let root = winpath::normalize_root(raw_path)?;
    let display = winpath::display_path(&root);
    let meta = root.join(META_DIR);

    if meta.exists() {
        return Err(StorageError::already_exists(display));
    }

    winpath::assert_writable(&root)?;

    if let Err(err) = std::fs::create_dir_all(&meta) {
        return Err(StorageError::io(Some(meta.as_path()), &err));
    }

    winpath::hide_directory(&meta);

    let timestamp = now_iso();
    let workspace = WorkspaceFile {
        schema_version: WORKSPACE_SCHEMA_VERSION,
        id: ulid::Ulid::new().to_string(),
        name: workspace_name(name, &root),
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

    let info = WorkspaceInfo {
        path: display,
        name: workspace.name,
        id: workspace.id,
        created_at: workspace.created,
    };

    if let Err(err) = app_state::add_recent(inner, &info.path, &info.name) {
        eprintln!("sujian: workspace created but recent list was not updated: {err}");
    }

    Ok(info)
}

pub fn open(inner: &AppStateInner, raw_path: &str) -> Result<WorkspaceInfo, StorageError> {
    let root = winpath::normalize_root(raw_path)?;
    let display = winpath::display_path(&root);
    let meta = root.join(META_DIR);
    let workspace_path = meta.join(WORKSPACE_FILE);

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
    };

    if let Err(err) = app_state::add_recent(inner, &info.path, &info.name) {
        eprintln!("sujian: workspace opened but recent list was not updated: {err}");
    }

    Ok(info)
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::{create, open};
    use crate::storage::app_state::{self, AppState};
    use crate::storage::error::ErrorCode;

    fn workspace_folder(temp: &TempDir, name: &str) -> PathBuf {
        let folder = temp.path().join(name);
        std::fs::create_dir(&folder).expect("create workspace folder");
        folder
    }

    use std::path::PathBuf;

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
        assert!(folder.join(".sujian").join("workspace.json").is_file());
        assert!(folder.join(".sujian").join("assets").is_dir());
        assert!(folder.join(".sujian").join("history").is_dir());
        assert!(folder.join(".sujian").join("trash").is_dir());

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
    fn opening_plain_folder_reports_not_found() {
        let temp = TempDir::new().expect("temp dir");
        let folder = workspace_folder(&temp, "plain");
        let inner = AppState::init(temp.path().join("config"))
            .expect("app state")
            .shared();

        let error = open(&inner, folder.to_str().expect("utf8")).expect_err("uninitialized");
        assert_eq!(error.code, ErrorCode::NotFound);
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
}
