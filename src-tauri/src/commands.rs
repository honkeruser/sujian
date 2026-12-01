use tauri::State;

use crate::model::{AppStateView, WorkspaceInfo};
use crate::storage::app_state::{self, AppState};
use crate::storage::error::StorageError;
use crate::storage::workspace;

async fn run_blocking<T, F>(task: F) -> Result<T, StorageError>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, StorageError> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|err| StorageError::internal(format!("blocking task failed: {err}")))?
}

#[tauri::command]
pub async fn app_state_get(state: State<'_, AppState>) -> Result<AppStateView, StorageError> {
    let inner = AppState::shared(state.inner());
    run_blocking(move || app_state::view(&inner)).await
}

#[tauri::command]
pub async fn workspace_open(
    state: State<'_, AppState>,
    path: String,
) -> Result<WorkspaceInfo, StorageError> {
    let inner = AppState::shared(state.inner());
    run_blocking(move || workspace::open(&inner, &path)).await
}

#[tauri::command]
pub async fn workspace_create(
    state: State<'_, AppState>,
    path: String,
    name: Option<String>,
) -> Result<WorkspaceInfo, StorageError> {
    let inner = AppState::shared(state.inner());
    run_blocking(move || workspace::create(&inner, &path, name)).await
}

#[tauri::command]
pub async fn workspace_recent_remove(
    state: State<'_, AppState>,
    path: String,
) -> Result<(), StorageError> {
    let inner = AppState::shared(state.inner());
    run_blocking(move || app_state::remove_recent(&inner, &path)).await
}
