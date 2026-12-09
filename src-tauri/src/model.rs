use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

pub const WORKSPACE_SCHEMA_VERSION: u32 = 1;

fn default_theme() -> String {
    "system".to_string()
}

fn default_editor_font_size() -> u32 {
    16
}

fn default_reading_font() -> String {
    "system".to_string()
}

fn default_editor_line_width() -> u32 {
    760
}

fn default_page_width() -> String {
    "standard".to_string()
}

fn default_editor_line_height() -> f32 {
    1.75
}

fn default_ui_density() -> String {
    "comfortable".to_string()
}

fn default_corner_radius() -> u32 {
    12
}

fn default_auto_save_delay_ms() -> u64 {
    800
}

fn default_page_background() -> String {
    "none".to_string()
}

fn default_page_background_tint() -> String {
    "auto".to_string()
}

fn default_page_background_strength() -> u32 {
    28
}

fn default_page_background_gap() -> f32 {
    1.0
}

fn default_page_background_scope() -> String {
    "full".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSettings {
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_editor_font_size")]
    pub editor_font_size: u32,
    #[serde(default)]
    pub accent_color: String,
    #[serde(default = "default_reading_font")]
    pub reading_font: String,
    #[serde(default = "default_editor_line_width")]
    pub editor_line_width: u32,
    #[serde(default = "default_page_width")]
    pub page_width: String,
    #[serde(default = "default_page_background")]
    pub page_background: String,
    #[serde(default = "default_page_background_tint")]
    pub page_background_tint: String,
    #[serde(default = "default_page_background_strength")]
    pub page_background_strength: u32,
    #[serde(default = "default_page_background_gap")]
    pub page_background_gap: f32,
    #[serde(default = "default_page_background_scope")]
    pub page_background_scope: String,
    #[serde(default)]
    pub page_background_image: String,
    #[serde(default = "default_editor_line_height")]
    pub editor_line_height: f32,
    #[serde(default = "default_ui_density")]
    pub ui_density: String,
    #[serde(default = "default_corner_radius")]
    pub corner_radius: u32,
    #[serde(default = "default_auto_save_delay_ms")]
    pub auto_save_delay_ms: u64,
    #[serde(default)]
    pub default_notebook_id: Option<String>,
    #[serde(default)]
    pub last_open_page: Option<String>,
    #[serde(default)]
    pub expanded_paths: Vec<String>,
    #[serde(default)]
    pub selected_path: Option<String>,
    #[serde(default)]
    pub sidebar_width: Option<u32>,
    #[serde(default)]
    pub inspector_width: Option<u32>,
    #[serde(default)]
    pub section_sidebar_collapsed: bool,
    #[serde(flatten)]
    pub extra: BTreeMap<String, serde_json::Value>,
}

impl Default for WorkspaceSettings {
    fn default() -> Self {
        Self {
            theme: default_theme(),
            editor_font_size: default_editor_font_size(),
            accent_color: String::new(),
            reading_font: default_reading_font(),
            editor_line_width: default_editor_line_width(),
            page_width: default_page_width(),
            page_background: default_page_background(),
            page_background_tint: default_page_background_tint(),
            page_background_strength: default_page_background_strength(),
            page_background_gap: default_page_background_gap(),
            page_background_scope: default_page_background_scope(),
            page_background_image: String::new(),
            editor_line_height: default_editor_line_height(),
            ui_density: default_ui_density(),
            corner_radius: default_corner_radius(),
            auto_save_delay_ms: default_auto_save_delay_ms(),
            default_notebook_id: None,
            last_open_page: None,
            expanded_paths: Vec::new(),
            selected_path: None,
            sidebar_width: None,
            inspector_width: None,
            section_sidebar_collapsed: false,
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
    pub settings: WorkspaceSettings,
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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettingsView {
    pub minimize_to_tray: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub name: String,
    pub identifier: String,
    pub license: String,
    pub workspace_path: Option<String>,
    pub data_dir: Option<String>,
    pub log_dir: Option<String>,
    pub config_dir: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NodeKind {
    Notebook,
    Section,
    Page,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeRef {
    pub rel_path: String,
    pub name: String,
    pub kind: NodeKind,
    pub id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageMeta {
    pub id: String,
    pub title: String,
    pub rel_path: String,
    pub notebook: String,
    pub section: String,
    pub created: String,
    pub updated: String,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageContent {
    pub meta: PageMeta,
    pub body: String,
    pub pdf: Option<PdfDocumentInfo>,
}

fn default_pdf_source_name() -> String {
    "document.pdf".to_string()
}

/// Metadata for a PDF-backed page. The binary lives under
/// .sujian/assets/<page id>/ and is never edited in place; annotations are
/// stored in a separate JSON sidecar.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfDocumentInfo {
    pub asset: String,
    pub sha256: String,
    #[serde(default = "default_pdf_source_name")]
    pub source_name: String,
    #[serde(default)]
    pub imported_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashEntry {
    pub id: String,
    pub kind: NodeKind,
    pub title: String,
    pub original_rel_path: String,
    pub deleted_at: String,
    pub broken: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub version_id: String,
    pub created_at: String,
    pub size_bytes: u64,
    pub word_count: u64,
    pub char_count: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryPreview {
    pub version_id: String,
    pub created_at: String,
    pub title: String,
    pub body: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub id: String,
    pub rel_path: String,
    pub title: String,
    pub excerpt: String,
    pub updated: String,
    pub score: f64,
    pub notebook_rel_path: String,
    pub section_rel_path: String,
    pub title_hit: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub hits: Vec<SearchHit>,
    pub total: u64,
    pub mode: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexStatusView {
    pub state: String,
    pub done: u32,
    pub total: u32,
    pub page_count: u32,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MindmapFile {
    pub file: String,
    pub title: String,
    pub data: serde_json::Value,
    pub updated: Option<String>,
    pub mtime_ms: u64,
    pub node_count: u32,
    pub thumbnail_svg: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MindmapSaved {
    pub file: String,
    pub title: String,
    pub updated: String,
    pub mtime_ms: u64,
    pub node_count: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DrawFile {
    pub file: String,
    pub title: String,
    pub scene: serde_json::Value,
    pub updated: Option<String>,
    pub mtime_ms: u64,
    pub element_count: u32,
    pub thumbnail_svg: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DrawSaved {
    pub file: String,
    pub title: String,
    pub updated: String,
    pub mtime_ms: u64,
    pub element_count: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InkFile {
    pub file: String,
    pub page_id: String,
    pub data: serde_json::Value,
    pub updated: Option<String>,
    pub mtime_ms: u64,
    pub item_count: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InkSaved {
    pub file: String,
    pub page_id: String,
    pub updated: String,
    pub mtime_ms: u64,
    pub item_count: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfAnnotationsFile {
    pub file: String,
    pub page_id: String,
    pub data: serde_json::Value,
    pub updated: Option<String>,
    pub mtime_ms: u64,
    pub item_count: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfAnnotationsSaved {
    pub file: String,
    pub page_id: String,
    pub updated: String,
    pub mtime_ms: u64,
    pub item_count: u32,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct WorkspaceSettingsPatch {
    pub theme: Option<String>,
    pub editor_font_size: Option<u32>,
    pub accent_color: Option<String>,
    pub reading_font: Option<String>,
    pub editor_line_width: Option<u32>,
    pub page_width: Option<String>,
    pub page_background: Option<String>,
    pub page_background_tint: Option<String>,
    pub page_background_strength: Option<u32>,
    pub page_background_gap: Option<f32>,
    pub page_background_scope: Option<String>,
    pub page_background_image: Option<String>,
    pub editor_line_height: Option<f32>,
    pub ui_density: Option<String>,
    pub corner_radius: Option<u32>,
    pub auto_save_delay_ms: Option<u64>,
    pub default_notebook_id: Option<String>,
    pub last_open_page: Option<String>,
    pub expanded_paths: Option<Vec<String>>,
    pub selected_path: Option<String>,
    pub sidebar_width: Option<u32>,
    pub inspector_width: Option<u32>,
    pub section_sidebar_collapsed: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageNode {
    pub id: String,
    pub title: String,
    pub rel_path: String,
    pub created: String,
    pub updated: String,
    pub broken: bool,
    pub pdf: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SectionNode {
    pub id: String,
    pub name: String,
    pub rel_path: String,
    pub order: i64,
    pub broken: bool,
    pub pages: Vec<PageNode>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotebookNode {
    pub id: String,
    pub name: String,
    pub icon: String,
    pub rel_path: String,
    pub order: i64,
    pub broken: bool,
    pub sections: Vec<SectionNode>,
}
