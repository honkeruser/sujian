use std::sync::Arc;

use serde::Deserialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::model::{
    AppInfo, AppSettingsView, AppStateView, DrawFile, DrawSaved, HistoryEntry, HistoryPreview,
    IndexStatusView, InkFile, InkSaved, MindmapFile, MindmapSaved, NodeKind, NodeRef, NotebookNode,
    PageContent, PageMeta, PdfAnnotationsFile, PdfAnnotationsSaved, SearchResult, TrashEntry,
    WorkspaceInfo, WorkspaceSettings,
    WorkspaceSettingsPatch,
};
use crate::storage::app_state::{self, AppState};
use crate::storage::error::StorageError;
use crate::storage::index::SearchFilters;
use crate::storage::{assets, backup, export, fs_repo, history, pdf, trash, workspace, Storage};

async fn run_blocking<T, F>(task: F) -> Result<T, StorageError>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, StorageError> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|err| StorageError::internal(format!("blocking task failed: {err}")))?
}

fn acquire(state: &State<'_, AppState>) -> Result<Arc<Storage>, StorageError> {
    app_state::current(&AppState::shared(state.inner()))
}

fn clean_filter(value: Option<String>) -> Option<String> {
    value
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

fn prepare_workspace_logs(state: &State<'_, AppState>, info: &WorkspaceInfo) {
    if let Ok(storage) = acquire(state) {
        if let Err(err) = crate::logging::ensure_workspace_log_dir(storage.root()) {
            log::warn!("failed to prepare workspace logs: {err}");
        }
    }
    log::info!("workspace opened at {}", info.path);
}

#[derive(Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SearchFiltersArg {
    notebook: Option<String>,
    section: Option<String>,
    tag: Option<String>,
    title_only: bool,
}

fn start_index_rebuild_if_needed(app: AppHandle, state: &State<'_, AppState>) {
    let Ok(storage) = acquire(state) else {
        return;
    };
    if !storage.needs_rebuild() {
        return;
    }
    if !storage.begin_background_rebuild() {
        return;
    }
    tauri::async_runtime::spawn_blocking(move || {
        let emitter = app;
        let result = storage.rebuild_index_with_progress(|status| {
            let _ = emitter.emit("index-status", status);
        });
        if let Err(err) = result {
            log::warn!("background index rebuild failed: {err}");
        }
        storage.finish_background_rebuild();
    });
}

fn open_directory(path: &std::path::Path) -> Result<(), StorageError> {
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg(path)
            .spawn()
            .map(|_| ())
            .map_err(|err| StorageError::io(Some(path), &err))
    }
    #[cfg(not(windows))]
    {
        std::process::Command::new("xdg-open")
            .arg(path)
            .spawn()
            .map(|_| ())
            .map_err(|err| StorageError::io(Some(path), &err))
    }
}

#[tauri::command]
pub async fn app_settings_get(state: State<'_, AppState>) -> Result<AppSettingsView, StorageError> {
    let inner = AppState::shared(state.inner());
    run_blocking(move || app_state::app_settings(&inner)).await
}

#[tauri::command]
pub async fn app_settings_update(
    state: State<'_, AppState>,
    minimize_to_tray: Option<bool>,
) -> Result<AppSettingsView, StorageError> {
    let inner = AppState::shared(state.inner());
    run_blocking(move || app_state::update_app_settings(&inner, minimize_to_tray)).await
}

#[tauri::command]
pub async fn app_info(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AppInfo, StorageError> {
    let inner = AppState::shared(state.inner());
    run_blocking(move || {
        let (workspace_path, data_dir, log_dir) = match app_state::current(&inner) {
            Ok(storage) => {
                let root = storage.root().to_path_buf();
                (
                    Some(crate::fsx::winpath::display_path(&root)),
                    Some(crate::fsx::winpath::display_path(&root.join(".sujian"))),
                    Some(crate::fsx::winpath::display_path(
                        &crate::logging::workspace_log_dir(&root),
                    )),
                )
            }
            Err(_) => (None, None, None),
        };
        Ok(AppInfo {
            version: app.package_info().version.to_string(),
            name: app.package_info().name.clone(),
            identifier: app.config().identifier.clone(),
            license: "未声明".to_string(),
            workspace_path,
            data_dir,
            log_dir,
            config_dir: crate::fsx::winpath::display_path(&inner.config_dir),
        })
    })
    .await
}

#[tauri::command]
pub async fn open_data_dir(state: State<'_, AppState>) -> Result<(), StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || {
        let meta = storage.root().join(".sujian");
        std::fs::create_dir_all(&meta).map_err(|err| StorageError::io(Some(&meta), &err))?;
        open_directory(&meta)
    })
    .await
}

#[tauri::command]
pub async fn open_log_dir(state: State<'_, AppState>) -> Result<(), StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || {
        let dir = crate::logging::ensure_workspace_log_dir(storage.root()).map_err(|err| {
            StorageError::io(
                Some(&crate::logging::workspace_log_dir(storage.root())),
                &err,
            )
        })?;
        open_directory(&dir)
    })
    .await
}

#[tauri::command]
pub fn window_hide_to_tray(app: AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
}

#[tauri::command]
pub fn window_show(app: AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[tauri::command]
pub fn app_exit(app: AppHandle) {
    log::info!("application exit requested");
    app.exit(0);
}

#[tauri::command]
pub async fn backup_export(
    state: State<'_, AppState>,
    dest_dir: String,
) -> Result<String, StorageError> {
    let storage = acquire(&state)?;
    let result = run_blocking(move || backup::export_workspace(&storage, &dest_dir)).await;
    match &result {
        Ok(path) => log::info!("workspace backup written to {path}"),
        Err(err) => log::warn!("workspace backup failed: {err}"),
    }
    result
}

#[tauri::command]
pub async fn backup_restore(
    app: AppHandle,
    state: State<'_, AppState>,
    zip_path: String,
    dest_dir: String,
) -> Result<WorkspaceInfo, StorageError> {
    let inner = AppState::shared(state.inner());
    let result = run_blocking(move || backup::restore_workspace(&inner, &zip_path, &dest_dir)).await;
    match &result {
        Ok(info) => log::info!("workspace restored to {}", info.path),
        Err(err) => log::warn!("workspace restore failed: {err}"),
    }
    let info = result?;
    start_index_rebuild_if_needed(app, &state);
    Ok(info)
}

#[tauri::command]
pub async fn page_export_html(
    state: State<'_, AppState>,
    rel_path: String,
    dest_path: String,
    html: String,
) -> Result<String, StorageError> {
    let storage = acquire(&state)?;
    let result =
        run_blocking(move || export::export_html(&storage, &rel_path, &dest_path, &html)).await;
    match &result {
        Ok(path) => log::info!("page HTML exported to {path}"),
        Err(err) => log::warn!("page HTML export failed: {err}"),
    }
    result
}

#[tauri::command]
pub async fn page_export_png(
    state: State<'_, AppState>,
    rel_path: String,
    dest_path: String,
    data_base64: String,
) -> Result<String, StorageError> {
    let storage = acquire(&state)?;
    let result = run_blocking(move || {
        export::export_png(&storage, &rel_path, &dest_path, &data_base64)
    })
    .await;
    match &result {
        Ok(path) => log::info!("page PNG exported to {path}"),
        Err(err) => log::warn!("page PNG export failed: {err}"),
    }
    result
}

#[tauri::command]
pub async fn asset_svg_read(
    state: State<'_, AppState>,
    rel_path: String,
) -> Result<String, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || export::read_svg_asset(&storage, &rel_path)).await
}

#[tauri::command]
pub async fn app_state_get(state: State<'_, AppState>) -> Result<AppStateView, StorageError> {
    let inner = AppState::shared(state.inner());
    run_blocking(move || app_state::view(&inner)).await
}

#[tauri::command]
pub async fn workspace_open(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<WorkspaceInfo, StorageError> {
    let inner = AppState::shared(state.inner());
    let info = run_blocking(move || workspace::open(&inner, &path)).await?;
    prepare_workspace_logs(&state, &info);
    start_index_rebuild_if_needed(app, &state);
    Ok(info)
}

#[tauri::command]
pub async fn workspace_create(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    name: Option<String>,
) -> Result<WorkspaceInfo, StorageError> {
    let inner = AppState::shared(state.inner());
    let info = run_blocking(move || workspace::create(&inner, &path, name)).await?;
    prepare_workspace_logs(&state, &info);
    start_index_rebuild_if_needed(app, &state);
    Ok(info)
}

#[tauri::command]
pub async fn workspace_recent_remove(
    state: State<'_, AppState>,
    path: String,
) -> Result<(), StorageError> {
    let inner = AppState::shared(state.inner());
    run_blocking(move || app_state::remove_recent(&inner, &path)).await
}

#[tauri::command]
pub async fn workspace_settings_update(
    state: State<'_, AppState>,
    patch: WorkspaceSettingsPatch,
) -> Result<WorkspaceSettings, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || workspace::update_settings(&storage, &patch)).await
}

#[tauri::command]
pub async fn tree_read(state: State<'_, AppState>) -> Result<Vec<NotebookNode>, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || fs_repo::read_tree(&storage)).await
}

#[tauri::command]
pub async fn notebook_create(
    state: State<'_, AppState>,
    name: String,
) -> Result<NodeRef, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || fs_repo::create_notebook(&storage, &name)).await
}

#[tauri::command]
pub async fn section_create(
    state: State<'_, AppState>,
    notebook_rel_path: String,
    name: String,
) -> Result<NodeRef, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || fs_repo::create_section(&storage, &notebook_rel_path, &name)).await
}

#[tauri::command]
pub async fn page_create(
    state: State<'_, AppState>,
    section_rel_path: String,
    title: Option<String>,
) -> Result<PageMeta, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || fs_repo::create_page(&storage, &section_rel_path, title.as_deref())).await
}

#[tauri::command]
pub async fn page_read(
    state: State<'_, AppState>,
    rel_path: String,
) -> Result<PageContent, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || fs_repo::read_page(&storage, &rel_path)).await
}

#[tauri::command]
pub async fn page_save(
    state: State<'_, AppState>,
    rel_path: String,
    body: String,
) -> Result<PageMeta, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || fs_repo::save_page(&storage, &rel_path, &body)).await
}

#[tauri::command]
pub async fn page_tags_update(
    state: State<'_, AppState>,
    rel_path: String,
    tags: Vec<String>,
) -> Result<PageMeta, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || fs_repo::update_tags(&storage, &rel_path, &tags)).await
}

#[tauri::command]
pub async fn history_list(
    state: State<'_, AppState>,
    page_id: String,
) -> Result<Vec<HistoryEntry>, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || history::list(&storage, &page_id)).await
}

#[tauri::command]
pub async fn history_read(
    state: State<'_, AppState>,
    page_id: String,
    version_id: String,
) -> Result<HistoryPreview, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || history::read(&storage, &page_id, &version_id)).await
}

#[tauri::command]
pub async fn history_snapshot_create(
    state: State<'_, AppState>,
    rel_path: String,
) -> Result<Option<HistoryEntry>, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || history::create_snapshot(&storage, &rel_path)).await
}

#[tauri::command]
pub async fn history_restore(
    state: State<'_, AppState>,
    rel_path: String,
    version_id: String,
) -> Result<PageMeta, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || history::restore(&storage, &rel_path, &version_id)).await
}

#[tauri::command]
pub async fn trash_list(state: State<'_, AppState>) -> Result<Vec<TrashEntry>, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || trash::list(&storage)).await
}

#[tauri::command]
pub async fn trash_restore(
    state: State<'_, AppState>,
    entry_id: String,
) -> Result<String, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || trash::restore(&storage, &entry_id)).await
}

#[tauri::command]
pub async fn trash_purge(state: State<'_, AppState>, entry_id: String) -> Result<(), StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || trash::purge(&storage, &entry_id)).await
}

#[tauri::command]
pub async fn trash_empty(state: State<'_, AppState>) -> Result<(), StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || trash::empty(&storage)).await
}

#[tauri::command]
pub async fn node_rename(
    state: State<'_, AppState>,
    rel_path: String,
    kind: NodeKind,
    new_name: String,
) -> Result<NodeRef, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || fs_repo::rename_node(&storage, &rel_path, kind, &new_name)).await
}

#[tauri::command]
pub async fn node_delete(
    state: State<'_, AppState>,
    rel_path: String,
    kind: NodeKind,
) -> Result<TrashEntry, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || fs_repo::delete_node(&storage, &rel_path, kind)).await
}

#[tauri::command]
pub async fn node_move(
    state: State<'_, AppState>,
    rel_path: String,
    kind: NodeKind,
    target_parent_rel_path: Option<String>,
    target_index: u32,
) -> Result<NodeRef, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || {
        fs_repo::move_node(
            &storage,
            &rel_path,
            kind,
            target_parent_rel_path.as_deref(),
            target_index as usize,
        )
    })
    .await
}

#[tauri::command]
pub async fn page_move(
    state: State<'_, AppState>,
    rel_path: String,
    target_section_rel_path: String,
) -> Result<PageMeta, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || fs_repo::move_page(&storage, &rel_path, &target_section_rel_path)).await
}

#[tauri::command]
pub async fn search(
    state: State<'_, AppState>,
    query: String,
    limit: Option<u32>,
    offset: Option<u32>,
    filters: Option<SearchFiltersArg>,
) -> Result<SearchResult, StorageError> {
    let storage = acquire(&state)?;
    let limit = limit.unwrap_or(50);
    let offset = offset.unwrap_or(0);
    let filters = filters.unwrap_or_default();
    let filters = SearchFilters {
        notebook: clean_filter(filters.notebook),
        section: clean_filter(filters.section),
        tag: clean_filter(filters.tag),
        title_only: filters.title_only,
    };
    run_blocking(move || storage.search_with_filters(&query, &filters, limit, offset)).await
}

#[tauri::command]
pub async fn index_rebuild(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<u32, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || {
        let emitter = app;
        storage.rebuild_index_with_progress(|status| {
            let _ = emitter.emit("index-status", status);
        })
    })
    .await
}

#[tauri::command]
pub async fn index_status(state: State<'_, AppState>) -> Result<IndexStatusView, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || Ok(storage.index_status())).await
}

#[tauri::command]
pub async fn index_tags(state: State<'_, AppState>) -> Result<Vec<String>, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || storage.index_tags()).await
}

#[tauri::command]
pub async fn export_page(
    state: State<'_, AppState>,
    rel_path: String,
    dest_dir: String,
) -> Result<Vec<String>, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || export::export_page(&storage, &rel_path, &dest_dir)).await
}

#[tauri::command]
pub async fn image_save(
    state: State<'_, AppState>,
    page_id: String,
    bytes: Vec<u8>,
    ext: String,
) -> Result<String, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || assets::save_image(&storage, &page_id, &bytes, &ext)).await
}

#[tauri::command]
pub async fn image_read(
    state: State<'_, AppState>,
    rel_path: String,
) -> Result<tauri::ipc::Response, StorageError> {
    let storage = acquire(&state)?;
    let bytes = run_blocking(move || assets::read_image(&storage, &rel_path)).await?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn mindmap_save(
    state: State<'_, AppState>,
    page_id: String,
    file: String,
    data: serde_json::Value,
    title: String,
    thumbnail_svg: Option<String>,
) -> Result<MindmapSaved, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || {
        assets::save_mindmap(
            &storage,
            &page_id,
            &file,
            &data,
            &title,
            thumbnail_svg.as_deref(),
        )
    })
    .await
}

#[tauri::command]
pub async fn mindmap_load(
    state: State<'_, AppState>,
    file: String,
) -> Result<MindmapFile, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || assets::load_mindmap(&storage, &file)).await
}

#[tauri::command]
pub async fn mindmap_duplicate(
    state: State<'_, AppState>,
    source_file: String,
    target_page_id: String,
) -> Result<String, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || assets::duplicate_mindmap(&storage, &source_file, &target_page_id)).await
}

#[tauri::command]
pub async fn draw_save(
    state: State<'_, AppState>,
    page_id: String,
    file: String,
    scene: serde_json::Value,
    title: String,
    thumbnail_svg: Option<String>,
) -> Result<DrawSaved, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || {
        assets::save_draw(
            &storage,
            &page_id,
            &file,
            &scene,
            &title,
            thumbnail_svg.as_deref(),
        )
    })
    .await
}

#[tauri::command]
pub async fn draw_load(state: State<'_, AppState>, file: String) -> Result<DrawFile, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || assets::load_draw(&storage, &file)).await
}

#[tauri::command]
pub async fn ink_save(
    state: State<'_, AppState>,
    page_id: String,
    document: serde_json::Value,
) -> Result<InkSaved, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || assets::save_ink(&storage, &page_id, &document)).await
}

#[tauri::command]
pub async fn ink_load(
    state: State<'_, AppState>,
    page_id: String,
) -> Result<Option<InkFile>, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || assets::load_ink(&storage, &page_id)).await
}

#[tauri::command]
pub async fn pdf_import(
    state: State<'_, AppState>,
    section_rel_path: String,
    source_path: String,
) -> Result<PageMeta, StorageError> {
    let storage = acquire(&state)?;
    let result = run_blocking(move || {
        pdf::import(&storage, &section_rel_path, &source_path)
    })
    .await;
    match &result {
        Ok(meta) => log::info!("PDF imported into {}", meta.rel_path),
        Err(err) => log::warn!("PDF import failed: {err}"),
    }
    result
}

#[tauri::command]
pub async fn pdf_read(
    state: State<'_, AppState>,
    rel_path: String,
) -> Result<tauri::ipc::Response, StorageError> {
    let storage = acquire(&state)?;
    let bytes = run_blocking(move || pdf::read(&storage, &rel_path)).await?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn pdf_annotations_load(
    state: State<'_, AppState>,
    rel_path: String,
) -> Result<Option<PdfAnnotationsFile>, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || pdf::load_annotations(&storage, &rel_path)).await
}

#[tauri::command]
pub async fn pdf_annotations_save(
    state: State<'_, AppState>,
    rel_path: String,
    document: serde_json::Value,
) -> Result<PdfAnnotationsSaved, StorageError> {
    let storage = acquire(&state)?;
    run_blocking(move || pdf::save_annotations(&storage, &rel_path, &document)).await
}

#[tauri::command]
pub async fn pdf_summary_export(
    state: State<'_, AppState>,
    rel_path: String,
    dest_path: String,
    markdown: String,
) -> Result<String, StorageError> {
    let storage = acquire(&state)?;
    let result = run_blocking(move || {
        pdf::export_summary(&storage, &rel_path, &dest_path, &markdown)
    })
    .await;
    match &result {
        Ok(path) => log::info!("PDF summary exported to {path}"),
        Err(err) => log::warn!("PDF summary export failed: {err}"),
    }
    result
}

#[tauri::command]
pub async fn pdf_export(
    state: State<'_, AppState>,
    rel_path: String,
    dest_path: String,
    data_base64: String,
) -> Result<String, StorageError> {
    let storage = acquire(&state)?;
    let result = run_blocking(move || {
        export::export_pdf(&storage, &rel_path, &dest_path, &data_base64)
    })
    .await;
    match &result {
        Ok(path) => log::info!("PDF exported to {path}"),
        Err(err) => log::warn!("PDF export failed: {err}"),
    }
    result
}
