use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

pub const WORKSPACE_SCHEMA_VERSION: u32 = 1;

fn default_theme() -> String {
    "system".to_string()
}

fn default_editor_font_size() -> u32 {
    16
}

fn default_auto_save_delay_ms() -> u64 {
    800
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSettings {
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_editor_font_size")]
    pub editor_font_size: u32,
    #[serde(default = "default_auto_save_delay_ms")]
    pub auto_save_delay_ms: u64,
    #[serde(default)]
    pub default_notebook_id: Option<String>,
    #[serde(default)]
    pub last_open_page: Option<String>,
    #[serde(default)]
    pub expanded_paths: Vec<String>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, serde_json::Value>,
}

impl Default for WorkspaceSettings {
    fn default() -> Self {
        Self {
            theme: default_theme(),
            editor_font_size: default_editor_font_size(),
            auto_save_delay_ms: default_auto_save_delay_ms(),
            default_notebook_id: None,
            last_open_page: None,
            expanded_paths: Vec::new(),
            extra: BTreeMap::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceFile {
    pub schema_version: u32,
    pub id: String,
    pub name: String,
    pub created: String,
    pub updated: String,
    #[serde(default)]
    pub settings: WorkspaceSettings,
    #[serde(flatten)]
    pub extra: BTreeMap<String, serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceInfo {
    pub path: String,
    pub name: String,
    pub id: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentWorkspace {
    pub path: String,
    pub name: String,
    pub last_opened: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentWorkspaceView {
    pub path: String,
    pub name: String,
    pub last_opened: String,
    pub exists: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppStateView {
    pub recent_workspaces: Vec<RecentWorkspaceView>,
    pub last_workspace: Option<String>,
}
