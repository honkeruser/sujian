use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

use serde::{Deserialize, Serialize};

use crate::fsx::atomic;
use crate::model::{AppSettingsView, AppStateView, RecentWorkspace, RecentWorkspaceView};

use super::error::{ErrorCode, StorageError};
use super::Storage;

const STATE_SCHEMA_VERSION: u32 = 1;
const MAX_RECENT: usize = 5;
const STATE_FILE: &str = "state.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StateFile {
    schema_version: u32,
    recent_workspaces: Vec<RecentWorkspace>,
    last_workspace: Option<String>,
    #[serde(default)]
    minimize_to_tray: bool,
}

impl Default for StateFile {
    fn default() -> Self {
        Self {
            schema_version: STATE_SCHEMA_VERSION,
            recent_workspaces: Vec::new(),
            last_workspace: None,
            minimize_to_tray: false,
        }
    }
}

pub struct AppState {
    inner: Arc<AppStateInner>,
}

pub struct AppStateInner {
    pub config_dir: PathBuf,
    data: Mutex<StateFile>,
    current: Mutex<Option<Arc<Storage>>>,
}

impl AppState {
    pub fn init(config_dir: PathBuf) -> Result<Self, StorageError> {
        std::fs::create_dir_all(&config_dir)
            .map_err(|err| StorageError::io(Some(config_dir.as_path()), &err))?;
        let data = load_state(&config_dir);
        Ok(Self {
            inner: Arc::new(AppStateInner {
                config_dir,
                data: Mutex::new(data),
                current: Mutex::new(None),
            }),
        })
    }

    pub fn shared(&self) -> Arc<AppStateInner> {
        Arc::clone(&self.inner)
    }
}

/// Remembers the workspace that the storage commands should operate on.
pub fn set_current(inner: &AppStateInner, storage: Arc<Storage>) {
    let mut slot = inner
        .current
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    *slot = Some(storage);
}

pub fn current(inner: &AppStateInner) -> Result<Arc<Storage>, StorageError> {
    let slot = inner
        .current
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    slot.clone()
        .ok_or_else(|| StorageError::new(ErrorCode::NotFound, "no workspace is open"))
}

fn load_state(config_dir: &Path) -> StateFile {
    let path = config_dir.join(STATE_FILE);
    if !path.exists() {
        return StateFile::default();
    }
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(err) => {
            eprintln!("sujian: failed to read app state: {err}");
            return StateFile::default();
        }
    };
    match serde_json::from_str::<StateFile>(&text) {
        Ok(mut state) => {
            if state.schema_version > STATE_SCHEMA_VERSION {
                eprintln!(
                    "sujian: app state schema {} is newer than supported {}",
                    state.schema_version, STATE_SCHEMA_VERSION
                );
                return StateFile::default();
            }
            state.schema_version = STATE_SCHEMA_VERSION;
            state.recent_workspaces.truncate(MAX_RECENT);
            state
        }
        Err(err) => {
            eprintln!("sujian: app state is invalid, starting fresh: {err}");
            StateFile::default()
        }
    }
}

fn lock_state(inner: &AppStateInner) -> Result<MutexGuard<'_, StateFile>, StorageError> {
    inner
        .data
        .lock()
        .map_err(|_| StorageError::internal("app state lock is poisoned"))
}

fn save_state(inner: &AppStateInner, state: &StateFile) -> Result<(), StorageError> {
    let bytes = serde_json::to_vec_pretty(state)
        .map_err(|err| StorageError::internal(format!("failed to serialize app state: {err}")))?;
    atomic::write_atomic(&inner.config_dir.join(STATE_FILE), &bytes)
}

fn normalize_for_compare(path: &str) -> String {
    let replaced = path.replace('/', "\\");
    let trimmed = replaced.trim_end_matches('\\');
    let value = if trimmed.is_empty() {
        replaced.as_str()
    } else {
        trimmed
    };
    value.to_lowercase()
}

fn same_path(left: &str, right: &str) -> bool {
    normalize_for_compare(left) == normalize_for_compare(right)
}

pub fn add_recent(inner: &AppStateInner, path: &str, name: &str) -> Result<(), StorageError> {
    let mut state = lock_state(inner)?;
    state
        .recent_workspaces
        .retain(|entry| !same_path(&entry.path, path));
    state.recent_workspaces.insert(
        0,
        RecentWorkspace {
            path: path.to_string(),
            name: name.to_string(),
            last_opened: super::workspace::now_iso(),
        },
    );
    state.recent_workspaces.truncate(MAX_RECENT);
    state.last_workspace = Some(path.to_string());
    save_state(inner, &state)
}

pub fn remove_recent(inner: &AppStateInner, path: &str) -> Result<(), StorageError> {
    let mut state = lock_state(inner)?;
    state
        .recent_workspaces
        .retain(|entry| !same_path(&entry.path, path));
    if state
        .last_workspace
        .as_deref()
        .is_some_and(|last| same_path(last, path))
    {
        state.last_workspace = None;
    }
    save_state(inner, &state)
}

pub fn view(inner: &AppStateInner) -> Result<AppStateView, StorageError> {
    let state = lock_state(inner)?;
    let mut recent: Vec<RecentWorkspaceView> = state
        .recent_workspaces
        .iter()
        .map(|entry| RecentWorkspaceView {
            path: entry.path.clone(),
            name: entry.name.clone(),
            last_opened: entry.last_opened.clone(),
            exists: Path::new(&entry.path).is_dir(),
        })
        .collect();
    recent.sort_by(|left, right| right.last_opened.cmp(&left.last_opened));
    recent.truncate(MAX_RECENT);
    Ok(AppStateView {
        recent_workspaces: recent,
        last_workspace: state.last_workspace.clone(),
    })
}

pub fn app_settings(inner: &AppStateInner) -> Result<AppSettingsView, StorageError> {
    let state = lock_state(inner)?;
    Ok(AppSettingsView {
        minimize_to_tray: state.minimize_to_tray,
    })
}

pub fn update_app_settings(
    inner: &AppStateInner,
    minimize_to_tray: Option<bool>,
) -> Result<AppSettingsView, StorageError> {
    let mut state = lock_state(inner)?;
    if let Some(value) = minimize_to_tray {
        state.minimize_to_tray = value;
    }
    save_state(inner, &state)?;
    Ok(AppSettingsView {
        minimize_to_tray: state.minimize_to_tray,
    })
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use tempfile::TempDir;

    use super::{add_recent, remove_recent, view, AppState};

    fn setup() -> (TempDir, Arc<super::AppStateInner>) {
        let temp = TempDir::new().expect("temp dir");
        let state = AppState::init(temp.path().join("config")).expect("app state");
        (temp, state.shared())
    }

    #[test]
    fn recents_are_capped_and_removable() {
        let (temp, inner) = setup();
        for index in 0..7 {
            let folder = temp.path().join(format!("workspace-{index}"));
            std::fs::create_dir(&folder).expect("create folder");
            add_recent(
                &inner,
                folder.to_str().expect("utf8"),
                &format!("WS {index}"),
            )
            .expect("add recent");
        }

        let state = view(&inner).expect("view");
        assert_eq!(state.recent_workspaces.len(), 5);
        assert_eq!(state.recent_workspaces[0].name, "WS 6");
        assert!(state.recent_workspaces.iter().all(|entry| entry.exists));

        let newest = state.recent_workspaces[0].path.clone();
        remove_recent(&inner, &newest).expect("remove recents");
        let state = view(&inner).expect("view after remove");
        assert_eq!(state.recent_workspaces.len(), 4);
        assert!(!state
            .recent_workspaces
            .iter()
            .any(|entry| entry.path == newest));
    }
}
