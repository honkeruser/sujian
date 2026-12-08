use std::path::Path;
use std::time::UNIX_EPOCH;

use chrono::{Local, SecondsFormat, TimeZone};
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};

use crate::fsx::{atomic, winpath};
use crate::model::{
    NodeKind, NodeRef, NotebookNode, PageContent, PageMeta, PageNode, SectionNode, TrashEntry,
};

use super::error::StorageError;
use super::frontmatter::{self, Frontmatter};
use super::pdf;
use super::trash::{TrashMetaFile, TRASH_DIR};
use super::workspace::now_iso;
use super::Storage;

const NOTEBOOK_FILE: &str = "notebook.json";
const SECTION_FILE: &str = "section.json";
const DEFAULT_TITLE: &str = "未命名";
const NODE_SCHEMA_VERSION: u32 = 1;
const MAX_TITLE_CHARS: usize = 120;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NodeMetaFile {
    #[serde(default = "default_schema_version")]
    schema_version: u32,
    #[serde(default)]
    id: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    icon: String,
    #[serde(default)]
    order: i64,
    #[serde(default)]
    created: String,
    #[serde(default)]
    updated: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    page_order: Vec<String>,
    #[serde(flatten)]
    extra: IndexMap<String, serde_json::Value>,
}

fn default_schema_version() -> u32 {
    NODE_SCHEMA_VERSION
}

fn at(mut error: StorageError, rel: &str) -> StorageError {
    error.path = Some(rel.to_string());
    error
}

fn display_name(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        DEFAULT_TITLE.to_string()
    } else {
        trimmed.chars().take(MAX_TITLE_CHARS).collect()
    }
}

fn normalize_rel(rel: &str) -> Result<String, StorageError> {
    Ok(winpath::rel_segments(rel)?.join("/"))
}

fn normalize_notebook_rel(rel: &str) -> Result<String, StorageError> {
    let normalized = normalize_rel(rel)?;
    if normalized.split('/').count() != 1 {
        return Err(StorageError::invalid_path(rel));
    }
    Ok(normalized)
}

fn normalize_section_rel(rel: &str) -> Result<String, StorageError> {
    let normalized = normalize_rel(rel)?;
    if normalized.split('/').count() != 2 {
        return Err(StorageError::invalid_path(rel));
    }
    Ok(normalized)
}

pub(crate) fn normalize_page_rel(rel: &str) -> Result<String, StorageError> {
    let normalized = normalize_rel(rel)?;
    if normalized.split('/').count() != 3 || !normalized.to_lowercase().ends_with(".md") {
        return Err(StorageError::invalid_path(rel));
    }
    Ok(normalized)
}

fn page_location(rel: &str) -> (String, String) {
    let mut parts = rel.split('/');
    let notebook = parts.next().unwrap_or_default().to_string();
    let section = parts.next().unwrap_or_default().to_string();
    (notebook, section)
}

fn read_text(path: &Path, rel: &str) -> Result<String, StorageError> {
    std::fs::read_to_string(path).map_err(|err| {
        if err.kind() == std::io::ErrorKind::NotFound {
            StorageError::not_found(rel, "file does not exist")
        } else {
            StorageError::io_rel(rel, &err)
        }
    })
}

fn write_bytes(path: &Path, bytes: &[u8], rel: &str) -> Result<(), StorageError> {
    atomic::write_atomic(path, bytes).map_err(|err| at(err, rel))
}

fn write_bytes_new(path: &Path, bytes: &[u8], rel: &str) -> Result<(), StorageError> {
    atomic::write_atomic_new(path, bytes).map_err(|err| at(err, rel))
}

fn ensure_directory(dir: &Path, rel: &str) -> Result<(), StorageError> {
    if dir.is_dir() {
        Ok(())
    } else {
        Err(StorageError::not_found(rel, "folder does not exist"))
    }
}

fn read_node_meta(path: &Path) -> Option<NodeMetaFile> {
    let text = std::fs::read_to_string(path).ok()?;
    serde_json::from_str(&text).ok()
}

fn write_node_meta(path: &Path, meta: &NodeMetaFile, rel: &str) -> Result<(), StorageError> {
    let bytes = serde_json::to_vec_pretty(meta).map_err(|err| {
        StorageError::internal(format!("failed to serialize node metadata: {err}"))
    })?;
    write_bytes(path, &bytes, rel)
}

fn next_order(dir: &Path, meta_file: &str) -> i64 {
    let mut highest = 0i64;
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 100;
    };
    for entry in entries.flatten() {
        if !entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false) {
            continue;
        }
        if let Some(meta) = read_node_meta(&entry.path().join(meta_file)) {
            highest = highest.max(meta.order);
        }
    }
    if highest == 0 {
        100
    } else {
        highest + 100
    }
}

pub(crate) fn build_page_meta(rel: &str, frontmatter: &Frontmatter, stem: &str) -> PageMeta {
    let (notebook, section) = page_location(rel);
    let title = if frontmatter.title.trim().is_empty() {
        stem.to_string()
    } else {
        frontmatter.title.clone()
    };
    PageMeta {
        id: frontmatter.id.clone(),
        title,
        rel_path: rel.to_string(),
        notebook,
        section,
        created: frontmatter.created.clone(),
        updated: frontmatter.updated.clone(),
        tags: frontmatter.tags.clone(),
    }
}

pub(crate) fn fill_missing_frontmatter(frontmatter: &mut Frontmatter, stem: &str) {
    if frontmatter.id.trim().is_empty() || frontmatter.id.starts_with("path:") {
        frontmatter.id = ulid::Ulid::new().to_string();
    }
    if frontmatter.title.trim().is_empty() {
        frontmatter.title = stem.to_string();
    }
    if frontmatter.created.trim().is_empty() {
        frontmatter.created = now_iso();
    }
    if frontmatter.updated.trim().is_empty() {
        frontmatter.updated = frontmatter.created.clone();
    }
}

fn normalize_body(body: &str) -> String {
    body.replace("\r\n", "\n")
        .trim_end_matches('\n')
        .to_string()
}

fn log_index_error(context: &str, error: StorageError) {
    eprintln!("sujian: {context} but index update failed: {error}");
}

pub fn create_notebook(storage: &Storage, name: &str) -> Result<NodeRef, StorageError> {
    let _write = storage.write_guard();
    let display = display_name(name);
    let base = winpath::sanitize_name(&display);
    let dir_name = winpath::unique_member_name(&base, None, storage.root());
    let rel = dir_name.clone();
    let dir = storage.resolve(&rel)?;
    std::fs::create_dir(&dir).map_err(|err| StorageError::io_rel(&rel, &err))?;

    let meta = NodeMetaFile {
        schema_version: NODE_SCHEMA_VERSION,
        id: ulid::Ulid::new().to_string(),
        name: display.clone(),
        icon: String::new(),
        order: next_order(storage.root(), NOTEBOOK_FILE),
        created: now_iso(),
        updated: now_iso(),
        page_order: Vec::new(),
        extra: IndexMap::new(),
    };
    let meta_rel = format!("{rel}/{NOTEBOOK_FILE}");
    if let Err(err) = write_node_meta(&dir.join(NOTEBOOK_FILE), &meta, &meta_rel) {
        let _ = std::fs::remove_dir_all(&dir);
        return Err(err);
    }

    Ok(NodeRef {
        rel_path: rel,
        name: display,
        kind: NodeKind::Notebook,
        id: meta.id,
    })
}

pub fn create_section(
    storage: &Storage,
    notebook_rel_path: &str,
    name: &str,
) -> Result<NodeRef, StorageError> {
    let _write = storage.write_guard();
    let notebook_rel = normalize_notebook_rel(notebook_rel_path)?;
    let notebook_dir = storage.resolve(&notebook_rel)?;
    ensure_directory(&notebook_dir, &notebook_rel)?;
    if !notebook_dir.join(NOTEBOOK_FILE).is_file() {
        return Err(StorageError::not_found(
            notebook_rel,
            "notebook metadata does not exist",
        ));
    }

    let display = display_name(name);
    let base = winpath::sanitize_name(&display);
    let dir_name = winpath::unique_member_name(&base, None, &notebook_dir);
    let rel = format!("{notebook_rel}/{dir_name}");
    let dir = storage.resolve(&rel)?;
    std::fs::create_dir(&dir).map_err(|err| StorageError::io_rel(&rel, &err))?;

    let meta = NodeMetaFile {
        schema_version: NODE_SCHEMA_VERSION,
        id: ulid::Ulid::new().to_string(),
        name: display.clone(),
        icon: String::new(),
        order: next_order(&notebook_dir, SECTION_FILE),
        created: now_iso(),
        updated: now_iso(),
        page_order: Vec::new(),
        extra: IndexMap::new(),
    };
    let meta_rel = format!("{rel}/{SECTION_FILE}");
    if let Err(err) = write_node_meta(&dir.join(SECTION_FILE), &meta, &meta_rel) {
        let _ = std::fs::remove_dir_all(&dir);
        return Err(err);
    }

    Ok(NodeRef {
        rel_path: rel,
        name: display,
        kind: NodeKind::Section,
        id: meta.id,
    })
}

pub fn create_page(
    storage: &Storage,
    section_rel_path: &str,
    title: Option<&str>,
) -> Result<PageMeta, StorageError> {
    let _write = storage.write_guard();
    let section_rel = normalize_section_rel(section_rel_path)?;
    let section_dir = storage.resolve(&section_rel)?;
    ensure_directory(&section_dir, &section_rel)?;
    if !section_dir.join(SECTION_FILE).is_file() {
        return Err(StorageError::not_found(
            section_rel,
            "section metadata does not exist",
        ));
    }

    let display = title
        .map(display_name)
        .unwrap_or_else(|| DEFAULT_TITLE.to_string());
    let base = winpath::sanitize_name(&display);
    let file_name = winpath::unique_member_name(&base, Some("md"), &section_dir);
    let rel = format!("{section_rel}/{file_name}");

    let timestamp = now_iso();
    let frontmatter = Frontmatter {
        id: ulid::Ulid::new().to_string(),
        title: display,
        created: timestamp.clone(),
        updated: timestamp,
        tags: Vec::new(),
        extra: IndexMap::new(),
    };
    let text = frontmatter::render_document(&frontmatter, "").map_err(StorageError::internal)?;
    let path = storage.resolve(&rel)?;
    write_bytes_new(&path, text.as_bytes(), &rel)?;
    if let Err(err) = append_page_order(storage, &section_rel, &file_name) {
        log_index_error("page created", err);
    }

    let stem = winpath::file_stem(&rel);
    let meta = build_page_meta(&rel, &frontmatter, &stem);
    if let Err(err) = storage.index_page(&meta, "") {
        log_index_error("page created", err);
    }
    Ok(meta)
}

fn mtime_iso(path: &Path) -> String {
    let timestamp = std::fs::metadata(path)
        .and_then(|meta| meta.modified())
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .and_then(|duration| {
            Local
                .timestamp_millis_opt(duration.as_millis() as i64)
                .single()
        });
    timestamp
        .map(|time| time.to_rfc3339_opts(SecondsFormat::Millis, false))
        .unwrap_or_else(now_iso)
}

/// Case-insensitive natural ordering, so "第 2 页" sorts before "第 10 页".
fn natural_cmp(left: &str, right: &str) -> std::cmp::Ordering {
    let left_chars: Vec<char> = left.chars().flat_map(char::to_lowercase).collect();
    let right_chars: Vec<char> = right.chars().flat_map(char::to_lowercase).collect();
    let mut left_index = 0usize;
    let mut right_index = 0usize;

    loop {
        if left_index >= left_chars.len() || right_index >= right_chars.len() {
            return left_chars.len().cmp(&right_chars.len());
        }
        if left_chars[left_index].is_ascii_digit() && right_chars[right_index].is_ascii_digit() {
            let left_start = left_index;
            let right_start = right_index;
            while left_index < left_chars.len() && left_chars[left_index].is_ascii_digit() {
                left_index += 1;
            }
            while right_index < right_chars.len() && right_chars[right_index].is_ascii_digit() {
                right_index += 1;
            }
            let left_number: u64 = left_chars[left_start..left_index]
                .iter()
                .collect::<String>()
                .parse()
                .unwrap_or(0);
            let right_number: u64 = right_chars[right_start..right_index]
                .iter()
                .collect::<String>()
                .parse()
                .unwrap_or(0);
            if left_number != right_number {
                return left_number.cmp(&right_number);
            }
            continue;
        }
        if left_chars[left_index] != right_chars[right_index] {
            return left_chars[left_index].cmp(&right_chars[right_index]);
        }
        left_index += 1;
        right_index += 1;
    }
}

fn visible_dir_entries(parent: &Path) -> Vec<std::fs::DirEntry> {
    let Ok(entries) = std::fs::read_dir(parent) else {
        return Vec::new();
    };
    let mut items: Vec<_> = entries
        .flatten()
        .filter(|entry| {
            let name = entry.file_name().to_string_lossy().to_string();
            !name.starts_with('.')
        })
        .collect();
    items.sort_by(|left, right| {
        natural_cmp(
            &left.file_name().to_string_lossy(),
            &right.file_name().to_string_lossy(),
        )
    });
    items
}

fn page_file_names(section_dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = visible_dir_entries(section_dir)
        .into_iter()
        .filter(|entry| {
            entry
                .file_type()
                .map(|kind| kind.is_file())
                .unwrap_or(false)
        })
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.to_lowercase().ends_with(".md") {
                Some(name)
            } else {
                None
            }
        })
        .collect();
    names.sort_by(|left, right| natural_cmp(left, right));
    names
}

fn ordered_page_names(section_dir: &Path, meta: &NodeMetaFile) -> Vec<String> {
    let available = page_file_names(section_dir);
    let mut ordered = Vec::with_capacity(available.len());
    for name in &meta.page_order {
        if available.iter().any(|candidate| candidate == name)
            && !ordered.iter().any(|candidate| candidate == name)
        {
            ordered.push(name.clone());
        }
    }
    for name in available {
        if !ordered.iter().any(|candidate| candidate == &name) {
            ordered.push(name);
        }
    }
    ordered
}

fn load_section_meta(storage: &Storage, section_rel: &str) -> Result<NodeMetaFile, StorageError> {
    let dir = storage.resolve(section_rel)?;
    ensure_directory(&dir, section_rel)?;
    read_node_meta(&dir.join(SECTION_FILE)).ok_or_else(|| {
        StorageError::not_found(
            format!("{section_rel}/{SECTION_FILE}"),
            "section metadata does not exist",
        )
    })
}

fn store_section_meta(
    storage: &Storage,
    section_rel: &str,
    meta: &NodeMetaFile,
) -> Result<(), StorageError> {
    let dir = storage.resolve(section_rel)?;
    write_node_meta(
        &dir.join(SECTION_FILE),
        meta,
        &format!("{section_rel}/{SECTION_FILE}"),
    )
}

/// Rewrites page order after a create, rename, delete or drag.
fn reorder_pages(
    storage: &Storage,
    section_rel: &str,
    moving: Option<&str>,
    insertion: Option<(&str, usize)>,
) -> Result<(), StorageError> {
    let dir = storage.resolve(section_rel)?;
    let mut meta = load_section_meta(storage, section_rel)?;
    let mut names = ordered_page_names(&dir, &meta);
    if let Some(moving_name) = moving {
        names.retain(|name| name != moving_name);
    }
    if let Some((inserted, index)) = insertion {
        names.retain(|name| name != inserted);
        let position = index.min(names.len());
        names.insert(position, inserted.to_string());
    }
    meta.page_order = names;
    store_section_meta(storage, section_rel, &meta)
}

fn append_page_order(
    storage: &Storage,
    section_rel: &str,
    file_name: &str,
) -> Result<(), StorageError> {
    let dir = storage.resolve(section_rel)?;
    let mut meta = load_section_meta(storage, section_rel)?;
    if !meta.page_order.iter().any(|name| name == file_name) {
        meta.page_order.push(file_name.to_string());
    }
    meta.page_order = ordered_page_names(&dir, &meta);
    store_section_meta(storage, section_rel, &meta)
}

fn remove_page_order(
    storage: &Storage,
    section_rel: &str,
    file_name: &str,
) -> Result<(), StorageError> {
    let mut meta = load_section_meta(storage, section_rel)?;
    meta.page_order.retain(|name| name != file_name);
    store_section_meta(storage, section_rel, &meta)
}

fn replace_page_order(
    storage: &Storage,
    section_rel: &str,
    old_name: &str,
    new_name: &str,
) -> Result<(), StorageError> {
    let mut meta = load_section_meta(storage, section_rel)?;
    for name in &mut meta.page_order {
        if name == old_name {
            *name = new_name.to_string();
        }
    }
    if !meta.page_order.iter().any(|name| name == new_name) {
        meta.page_order.push(new_name.to_string());
    }
    store_section_meta(storage, section_rel, &meta)
}

fn read_page_node(path: &Path, rel: &str, stem: &str) -> PageNode {
    let fallback_updated = mtime_iso(path);
    let text = match std::fs::read_to_string(path) {
        Ok(text) => text,
        Err(_) => {
            return PageNode {
                id: format!("path:{rel}"),
                title: stem.to_string(),
                rel_path: rel.to_string(),
                created: fallback_updated.clone(),
                updated: fallback_updated,
                broken: true,
                pdf: false,
            }
        }
    };
    let document = match frontmatter::parse_document(&text) {
        Ok(document) => document,
        Err(_) => {
            return PageNode {
                id: format!("path:{rel}"),
                title: stem.to_string(),
                rel_path: rel.to_string(),
                created: fallback_updated.clone(),
                updated: fallback_updated,
                broken: true,
                pdf: false,
            }
        }
    };
    let mut meta = document.frontmatter.unwrap_or_default();
    let broken = meta.id.trim().is_empty()
        || meta.created.trim().is_empty()
        || meta.updated.trim().is_empty();
    fill_missing_frontmatter(&mut meta, stem);
    let pdf = meta.extra.contains_key("sujianPdf");
    PageNode {
        id: meta.id,
        title: meta.title,
        rel_path: rel.to_string(),
        created: meta.created,
        updated: meta.updated,
        broken,
        pdf,
    }
}

/// Reads the three-level tree straight from disk. index.db is not consulted.
pub fn read_tree(storage: &Storage) -> Result<Vec<NotebookNode>, StorageError> {
    let mut notebooks = Vec::new();
    for entry in visible_dir_entries(storage.root()) {
        if !entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false) {
            continue;
        }
        let notebook_dir = entry.path();
        let notebook_name = entry.file_name().to_string_lossy().to_string();
        let Some(notebook_meta) = read_node_meta(&notebook_dir.join(NOTEBOOK_FILE)) else {
            continue;
        };
        let notebook_rel = storage.to_rel(&notebook_dir)?;
        let mut sections = Vec::new();
        for section_entry in visible_dir_entries(&notebook_dir) {
            if !section_entry
                .file_type()
                .map(|kind| kind.is_dir())
                .unwrap_or(false)
            {
                continue;
            }
            let section_dir = section_entry.path();
            let section_name = section_entry.file_name().to_string_lossy().to_string();
            let section_meta = read_node_meta(&section_dir.join(SECTION_FILE));
            let section_rel = format!("{notebook_rel}/{section_name}");
            let fallback_meta = NodeMetaFile {
                schema_version: NODE_SCHEMA_VERSION,
                id: format!("path:{section_rel}"),
                name: section_name.clone(),
                icon: String::new(),
                order: 999_999,
                created: String::new(),
                updated: String::new(),
                page_order: Vec::new(),
                extra: IndexMap::new(),
            };
            let has_meta = section_meta.is_some();
            let meta = section_meta.unwrap_or(fallback_meta);
            let broken = !has_meta || meta.id.trim().is_empty() || meta.name.trim().is_empty();
            let page_names = ordered_page_names(&section_dir, &meta);
            let mut pages = Vec::with_capacity(page_names.len());
            for name in page_names {
                let path = section_dir.join(&name);
                let page_rel = format!("{section_rel}/{name}");
                let stem = name
                    .rsplit_once('.')
                    .map(|(stem, _)| stem.to_string())
                    .unwrap_or_else(|| name.clone());
                pages.push(read_page_node(&path, &page_rel, &stem));
            }
            sections.push(SectionNode {
                id: if meta.id.trim().is_empty() {
                    format!("path:{section_rel}")
                } else {
                    meta.id
                },
                name: if meta.name.trim().is_empty() {
                    section_name
                } else {
                    meta.name
                },
                rel_path: section_rel,
                order: meta.order,
                broken,
                pages,
            });
        }
        sections.sort_by(|left, right| {
            left.order
                .cmp(&right.order)
                .then_with(|| natural_cmp(&left.name, &right.name))
                .then_with(|| natural_cmp(&left.rel_path, &right.rel_path))
        });
        notebooks.push(NotebookNode {
            id: if notebook_meta.id.trim().is_empty() {
                format!("path:{notebook_rel}")
            } else {
                notebook_meta.id
            },
            name: if notebook_meta.name.trim().is_empty() {
                notebook_name
            } else {
                notebook_meta.name
            },
            icon: notebook_meta.icon,
            rel_path: notebook_rel,
            order: notebook_meta.order,
            broken: false,
            sections,
        });
    }
    notebooks.sort_by(|left, right| {
        left.order
            .cmp(&right.order)
            .then_with(|| natural_cmp(&left.name, &right.name))
            .then_with(|| natural_cmp(&left.rel_path, &right.rel_path))
    });
    Ok(notebooks)
}

pub fn read_page(storage: &Storage, rel_path: &str) -> Result<PageContent, StorageError> {
    let rel = normalize_page_rel(rel_path)?;
    let path = storage.resolve(&rel)?;
    if !path.is_file() {
        return Err(StorageError::not_found(rel, "page does not exist"));
    }
    let text = read_text(&path, &rel)?;
    let document = frontmatter::parse_document(&text)
        .map_err(|err| StorageError::parse_error(rel.clone(), err))?;

    let stem = winpath::file_stem(&rel);
    let mut frontmatter = document.frontmatter.unwrap_or_else(|| Frontmatter {
        id: format!("path:{rel}"),
        title: stem.clone(),
        created: now_iso(),
        updated: now_iso(),
        tags: Vec::new(),
        extra: IndexMap::new(),
    });
    if frontmatter.id.trim().is_empty() {
        frontmatter.id = format!("path:{rel}");
    }
    if frontmatter.created.trim().is_empty() {
        frontmatter.created = now_iso();
    }
    if frontmatter.updated.trim().is_empty() {
        frontmatter.updated = frontmatter.created.clone();
    }
    if frontmatter.title.trim().is_empty() {
        frontmatter.title = stem.clone();
    }

    let pdf = pdf::info_from_frontmatter(&frontmatter);
    Ok(PageContent {
        meta: build_page_meta(&rel, &frontmatter, &stem),
        body: document.body,
        pdf,
    })
}

/// Saves the body and bumps frontmatter.updated only when the text changed.
pub fn save_page(storage: &Storage, rel_path: &str, body: &str) -> Result<PageMeta, StorageError> {
    let _write = storage.write_guard();
    let rel = normalize_page_rel(rel_path)?;
    let path = storage.resolve(&rel)?;
    if !path.is_file() {
        return Err(StorageError::not_found(rel, "page does not exist"));
    }
    let text = read_text(&path, &rel)?;
    let document = frontmatter::parse_document(&text)
        .map_err(|err| StorageError::parse_error(rel.clone(), err))?;

    let stem = winpath::file_stem(&rel);
    let mut frontmatter = document.frontmatter.unwrap_or_default();
    fill_missing_frontmatter(&mut frontmatter, &stem);

    let next_body = normalize_body(body);
    let unchanged = normalize_body(&document.body) == next_body;

    let meta = if unchanged {
        build_page_meta(&rel, &frontmatter, &stem)
    } else {
        frontmatter.updated = now_iso();
        let rendered = frontmatter::render_document(&frontmatter, &next_body)
            .map_err(|err| StorageError::parse_error(rel.clone(), err))?;
        write_bytes(&path, rendered.as_bytes(), &rel)?;
        let meta = build_page_meta(&rel, &frontmatter, &stem);
        if let Err(err) = storage.index_page(&meta, &next_body) {
            log_index_error("page saved", err);
        }
        if let Err(err) =
            super::history::maybe_snapshot(storage, &meta.id, &rendered, chrono::Utc::now(), false)
        {
            eprintln!("sujian: page saved but history snapshot failed: {err}");
        }
        meta
    };

    Ok(meta)
}

/// Replaces the page's tags and persists them in frontmatter.
pub fn update_tags(
    storage: &Storage,
    rel_path: &str,
    tags: &[String],
) -> Result<PageMeta, StorageError> {
    let _write = storage.write_guard();
    let rel = normalize_page_rel(rel_path)?;
    let path = storage.resolve(&rel)?;
    if !path.is_file() {
        return Err(StorageError::not_found(rel, "page does not exist"));
    }
    let text = read_text(&path, &rel)?;
    let document = frontmatter::parse_document(&text)
        .map_err(|err| StorageError::parse_error(rel.clone(), err))?;
    let stem = winpath::file_stem(&rel);
    let mut frontmatter = document.frontmatter.unwrap_or_default();
    fill_missing_frontmatter(&mut frontmatter, &stem);

    let next_tags = normalize_tags(tags);
    if next_tags == frontmatter.tags {
        return Ok(build_page_meta(&rel, &frontmatter, &stem));
    }
    frontmatter.tags = next_tags;
    frontmatter.updated = now_iso();
    let rendered = frontmatter::render_document(&frontmatter, &document.body)
        .map_err(|err| StorageError::parse_error(rel.clone(), err))?;
    write_bytes(&path, rendered.as_bytes(), &rel)?;
    let meta = build_page_meta(&rel, &frontmatter, &stem);
    if let Err(err) = storage.index_page(&meta, &document.body) {
        log_index_error("page tags updated", err);
    }
    Ok(meta)
}

fn normalize_tags(tags: &[String]) -> Vec<String> {
    let mut normalized = Vec::new();
    for tag in tags {
        let trimmed = tag.trim();
        if trimmed.is_empty() {
            continue;
        }
        let value: String = trimmed.chars().take(32).collect();
        if normalized.iter().any(|existing| existing == &value) {
            continue;
        }
        normalized.push(value);
        if normalized.len() >= 32 {
            break;
        }
    }
    normalized
}

pub fn rename_node(
    storage: &Storage,
    rel_path: &str,
    kind: NodeKind,
    new_name: &str,
) -> Result<NodeRef, StorageError> {
    let _write = storage.write_guard();
    match kind {
        NodeKind::Page => rename_page(storage, rel_path, new_name),
        NodeKind::Section => {
            rename_container(storage, rel_path, NodeKind::Section, SECTION_FILE, new_name)
        }
        NodeKind::Notebook => rename_container(
            storage,
            rel_path,
            NodeKind::Notebook,
            NOTEBOOK_FILE,
            new_name,
        ),
    }
}

fn rename_page(storage: &Storage, rel_path: &str, new_name: &str) -> Result<NodeRef, StorageError> {
    let rel = normalize_page_rel(rel_path)?;
    let path = storage.resolve(&rel)?;
    if !path.is_file() {
        return Err(StorageError::not_found(rel, "page does not exist"));
    }
    let text = read_text(&path, &rel)?;
    let document = frontmatter::parse_document(&text)
        .map_err(|err| StorageError::parse_error(rel.clone(), err))?;

    let stem = winpath::file_stem(&rel);
    let mut frontmatter = document.frontmatter.unwrap_or_default();
    fill_missing_frontmatter(&mut frontmatter, &stem);

    let display = display_name(new_name);
    frontmatter.title = display.clone();
    frontmatter.updated = now_iso();

    let parent = path
        .parent()
        .ok_or_else(|| StorageError::invalid_path(rel.clone()))?;
    let parent_rel = storage.to_rel(parent)?;
    let current_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .map(|name| name.to_string());
    let base = winpath::sanitize_name(&display);
    let target_name =
        winpath::unique_member_name_excluding(&base, Some("md"), parent, current_name.as_deref());
    let new_rel = format!("{parent_rel}/{target_name}");

    let rendered = frontmatter::render_document(&frontmatter, &document.body)
        .map_err(|err| StorageError::parse_error(new_rel.clone(), err))?;

    if current_name.as_deref() == Some(target_name.as_str()) {
        write_bytes(&path, rendered.as_bytes(), &new_rel)?;
    } else {
        let target = parent.join(&target_name);
        write_bytes_new(&target, rendered.as_bytes(), &new_rel)?;
        if let Err(err) = std::fs::remove_file(&path) {
            eprintln!("sujian: renamed page left the old file behind ({rel}): {err}");
        }
        if let Ok(parent_rel) = storage.to_rel(parent) {
            if let Some(old_name) = current_name.as_deref() {
                if let Err(err) = replace_page_order(storage, &parent_rel, old_name, &target_name) {
                    log_index_error("page renamed", err);
                }
            }
        }
    }

    let meta = build_page_meta(&new_rel, &frontmatter, &winpath::file_stem(&new_rel));
    if let Err(err) = storage.index_page(&meta, &document.body) {
        log_index_error("page renamed", err);
    }

    Ok(NodeRef {
        rel_path: new_rel,
        name: display,
        kind: NodeKind::Page,
        id: frontmatter.id,
    })
}

fn rename_container(
    storage: &Storage,
    rel_path: &str,
    kind: NodeKind,
    meta_file: &str,
    new_name: &str,
) -> Result<NodeRef, StorageError> {
    let rel = match kind {
        NodeKind::Notebook => normalize_notebook_rel(rel_path)?,
        NodeKind::Section => normalize_section_rel(rel_path)?,
        NodeKind::Page => return Err(StorageError::invalid_path(rel_path)),
    };
    let dir = storage.resolve(&rel)?;
    ensure_directory(&dir, &rel)?;
    let meta_path = dir.join(meta_file);
    let Some(mut meta) = read_node_meta(&meta_path) else {
        return Err(StorageError::not_found(
            format!("{rel}/{meta_file}"),
            "node metadata does not exist",
        ));
    };

    let display = display_name(new_name);
    let base = winpath::sanitize_name(&display);
    let parent = dir
        .parent()
        .ok_or_else(|| StorageError::invalid_path(rel.clone()))?;
    let parent_rel = if parent == storage.root() {
        String::new()
    } else {
        storage.to_rel(parent)?
    };
    let current_name = dir
        .file_name()
        .and_then(|name| name.to_str())
        .map(|name| name.to_string());
    let target_name =
        winpath::unique_member_name_excluding(&base, None, parent, current_name.as_deref());
    let target_rel = if parent_rel.is_empty() {
        target_name.clone()
    } else {
        format!("{parent_rel}/{target_name}")
    };
    let target_dir = parent.join(&target_name);

    if current_name.as_deref() != Some(target_name.as_str()) {
        atomic::move_no_replace(&dir, &target_dir)
            .map_err(|err| StorageError::io_rel(&rel, &err))?;
    }

    meta.name = display.clone();
    meta.updated = now_iso();
    let target_meta_rel = format!("{target_rel}/{meta_file}");
    write_node_meta(&target_dir.join(meta_file), &meta, &target_meta_rel)?;

    if rel != target_rel {
        if let Err(err) = storage.index_remove_under(&rel) {
            log_index_error("nodes renamed", err);
        }
        if let Err(err) = storage.reindex_subtree(&target_rel) {
            log_index_error("nodes renamed", err);
        }
    }

    Ok(NodeRef {
        rel_path: target_rel,
        name: display,
        kind,
        id: meta.id,
    })
}

pub fn move_page(
    storage: &Storage,
    rel_path: &str,
    target_section_rel_path: &str,
) -> Result<PageMeta, StorageError> {
    let _write = storage.write_guard();
    let rel = normalize_page_rel(rel_path)?;
    let target_section = normalize_section_rel(target_section_rel_path)?;
    let source = storage.resolve(&rel)?;
    if !source.is_file() {
        return Err(StorageError::not_found(rel, "page does not exist"));
    }
    let target_dir = storage.resolve(&target_section)?;
    ensure_directory(&target_dir, &target_section)?;
    if !target_dir.join(SECTION_FILE).is_file() {
        return Err(StorageError::not_found(
            target_section,
            "section metadata does not exist",
        ));
    }

    let text = read_text(&source, &rel)?;
    let document = frontmatter::parse_document(&text)
        .map_err(|err| StorageError::parse_error(rel.clone(), err))?;
    let stem = winpath::file_stem(&rel);
    let mut frontmatter = document.frontmatter.unwrap_or_default();
    fill_missing_frontmatter(&mut frontmatter, &stem);

    let current_parent = winpath::parent_rel(&rel).unwrap_or_default();
    if current_parent == target_section {
        return Ok(build_page_meta(&rel, &frontmatter, &stem));
    }
    let current_name = source
        .file_name()
        .and_then(|value| value.to_str())
        .map(|value| value.to_string())
        .ok_or_else(|| StorageError::invalid_path(rel.clone()))?;

    let file_name = winpath::unique_member_name_excluding(&stem, Some("md"), &target_dir, None);
    let new_rel = format!("{target_section}/{file_name}");
    let target = target_dir.join(&file_name);
    atomic::move_no_replace(&source, &target).map_err(|err| StorageError::io_rel(&rel, &err))?;

    let meta = build_page_meta(&new_rel, &frontmatter, &stem);
    if let Err(err) = storage.index_page(&meta, &document.body) {
        log_index_error("page moved", err);
    }
    if let Err(err) = remove_page_order(storage, &current_parent, &current_name) {
        log_index_error("page moved", err);
    }
    if let Err(err) = reorder_pages(
        storage,
        &target_section,
        None,
        Some((&file_name, usize::MAX)),
    ) {
        log_index_error("page moved", err);
    }
    Ok(meta)
}

fn renumber_containers(
    _storage: &Storage,
    parent: &Path,
    parent_rel: &str,
    meta_file: &str,
    moving_name: &str,
    target_index: usize,
) -> Result<(), StorageError> {
    let mut entries: Vec<(String, std::path::PathBuf, NodeMetaFile)> = Vec::new();
    for entry in visible_dir_entries(parent) {
        if !entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false) {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if let Some(meta) = read_node_meta(&entry.path().join(meta_file)) {
            entries.push((name, entry.path(), meta));
        }
    }
    entries.sort_by(|left, right| {
        left.2
            .order
            .cmp(&right.2.order)
            .then_with(|| natural_cmp(&left.2.name, &right.2.name))
            .then_with(|| natural_cmp(&left.0, &right.0))
    });

    if !moving_name.is_empty() {
        if let Some(position) = entries.iter().position(|entry| entry.0 == moving_name) {
            let item = entries.remove(position);
            let index = target_index.min(entries.len());
            entries.insert(index, item);
        }
    }

    for (index, (name, dir, meta)) in entries.iter_mut().enumerate() {
        let order = ((index as i64) + 1) * 100;
        if meta.order == order {
            continue;
        }
        meta.order = order;
        let meta_rel = if parent_rel.is_empty() {
            format!("{name}/{meta_file}")
        } else {
            format!("{parent_rel}/{name}/{meta_file}")
        };
        write_node_meta(&dir.join(meta_file), meta, &meta_rel)?;
    }
    Ok(())
}

/// Reorders or moves a notebook, section or page inside the workspace tree.
///
/// Containers keep their identity by id; only directories move. Pages keep
/// their id and content, and section.json records their manual order.
pub fn move_node(
    storage: &Storage,
    rel_path: &str,
    kind: NodeKind,
    target_parent_rel_path: Option<&str>,
    target_index: usize,
) -> Result<NodeRef, StorageError> {
    let _write = storage.write_guard();
    match kind {
        NodeKind::Notebook => {
            let rel = normalize_notebook_rel(rel_path)?;
            let dir = storage.resolve(&rel)?;
            ensure_directory(&dir, &rel)?;
            let meta = read_node_meta(&dir.join(NOTEBOOK_FILE)).ok_or_else(|| {
                StorageError::not_found(
                    format!("{rel}/{NOTEBOOK_FILE}"),
                    "notebook metadata does not exist",
                )
            })?;
            let name = dir
                .file_name()
                .and_then(|value| value.to_str())
                .map(|value| value.to_string())
                .ok_or_else(|| StorageError::invalid_path(rel.clone()))?;
            renumber_containers(
                storage,
                storage.root(),
                "",
                NOTEBOOK_FILE,
                &name,
                target_index,
            )?;
            Ok(NodeRef {
                rel_path: rel,
                name: if meta.name.trim().is_empty() {
                    name
                } else {
                    meta.name
                },
                kind,
                id: meta.id,
            })
        }
        NodeKind::Section => {
            let rel = normalize_section_rel(rel_path)?;
            let target_notebook = normalize_notebook_rel(
                target_parent_rel_path.ok_or_else(|| StorageError::invalid_path(rel.clone()))?,
            )?;
            let target_dir = storage.resolve(&target_notebook)?;
            ensure_directory(&target_dir, &target_notebook)?;
            if !target_dir.join(NOTEBOOK_FILE).is_file() {
                return Err(StorageError::not_found(
                    target_notebook,
                    "notebook metadata does not exist",
                ));
            }
            let source_dir = storage.resolve(&rel)?;
            ensure_directory(&source_dir, &rel)?;
            let meta = read_node_meta(&source_dir.join(SECTION_FILE)).ok_or_else(|| {
                StorageError::not_found(
                    format!("{rel}/{SECTION_FILE}"),
                    "section metadata does not exist",
                )
            })?;
            let source_name = source_dir
                .file_name()
                .and_then(|value| value.to_str())
                .map(|value| value.to_string())
                .ok_or_else(|| StorageError::invalid_path(rel.clone()))?;
            let same_parent = winpath::parent_rel(&rel).as_deref() == Some(&target_notebook);

            let target_name = if same_parent {
                source_name.clone()
            } else {
                winpath::unique_member_name(&source_name, None, &target_dir)
            };
            let target_rel = format!("{target_notebook}/{target_name}");

            if !same_parent {
                atomic::move_no_replace(&source_dir, &target_dir.join(&target_name))
                    .map_err(|err| StorageError::io_rel(&rel, &err))?;
            }
            renumber_containers(
                storage,
                &target_dir,
                &target_notebook,
                SECTION_FILE,
                &target_name,
                target_index,
            )?;
            if !same_parent {
                if let Some(source_parent) = winpath::parent_rel(&rel) {
                    if let Ok(source_parent_dir) = storage.resolve(&source_parent) {
                        let _ = renumber_containers(
                            storage,
                            &source_parent_dir,
                            &source_parent,
                            SECTION_FILE,
                            "",
                            0,
                        );
                    }
                    if let Err(err) = storage.index_remove_under(&rel) {
                        log_index_error("section moved", err);
                    }
                    if let Err(err) = storage.reindex_subtree(&target_rel) {
                        log_index_error("section moved", err);
                    }
                }
            }
            Ok(NodeRef {
                rel_path: target_rel,
                name: if meta.name.trim().is_empty() {
                    source_name
                } else {
                    meta.name
                },
                kind,
                id: meta.id,
            })
        }
        NodeKind::Page => {
            let rel = normalize_page_rel(rel_path)?;
            let target_section = normalize_section_rel(
                target_parent_rel_path.ok_or_else(|| StorageError::invalid_path(rel.clone()))?,
            )?;
            let source = storage.resolve(&rel)?;
            if !source.is_file() {
                return Err(StorageError::not_found(rel, "page does not exist"));
            }
            let target_dir = storage.resolve(&target_section)?;
            ensure_directory(&target_dir, &target_section)?;
            if !target_dir.join(SECTION_FILE).is_file() {
                return Err(StorageError::not_found(
                    target_section,
                    "section metadata does not exist",
                ));
            }

            let text = read_text(&source, &rel)?;
            let document = frontmatter::parse_document(&text)
                .map_err(|err| StorageError::parse_error(rel.clone(), err))?;
            let stem = winpath::file_stem(&rel);
            let mut frontmatter = document.frontmatter.unwrap_or_default();
            fill_missing_frontmatter(&mut frontmatter, &stem);

            let source_parent = winpath::parent_rel(&rel).unwrap_or_default();
            let current_name = source
                .file_name()
                .and_then(|value| value.to_str())
                .map(|value| value.to_string())
                .ok_or_else(|| StorageError::invalid_path(rel.clone()))?;
            let same_parent = source_parent == target_section;
            let file_name = if same_parent {
                current_name.clone()
            } else {
                winpath::unique_member_name(&stem, Some("md"), &target_dir)
            };
            let new_rel = format!("{target_section}/{file_name}");

            if !same_parent {
                atomic::move_no_replace(&source, &target_dir.join(&file_name))
                    .map_err(|err| StorageError::io_rel(&rel, &err))?;
                remove_page_order(storage, &source_parent, &current_name)?;
                reorder_pages(
                    storage,
                    &target_section,
                    None,
                    Some((&file_name, target_index)),
                )?;
                let meta = build_page_meta(&new_rel, &frontmatter, &stem);
                if let Err(err) = storage.index_page(&meta, &document.body) {
                    log_index_error("page moved", err);
                }
                return Ok(NodeRef {
                    rel_path: new_rel,
                    name: meta.title,
                    kind,
                    id: meta.id,
                });
            }

            reorder_pages(
                storage,
                &target_section,
                Some(&current_name),
                Some((&current_name, target_index)),
            )?;
            let page_title = build_page_meta(&rel, &frontmatter, &stem).title;
            Ok(NodeRef {
                rel_path: rel,
                name: page_title,
                kind,
                id: frontmatter.id,
            })
        }
    }
}

pub fn delete_node(
    storage: &Storage,
    rel_path: &str,
    kind: NodeKind,
) -> Result<TrashEntry, StorageError> {
    let _write = storage.write_guard();
    let rel = match kind {
        NodeKind::Notebook => normalize_notebook_rel(rel_path)?,
        NodeKind::Section => normalize_section_rel(rel_path)?,
        NodeKind::Page => normalize_page_rel(rel_path)?,
    };
    let path = storage.resolve(&rel)?;
    if !path.exists() {
        return Err(StorageError::not_found(rel, "node does not exist"));
    }

    let (title, page_id, notebook_id, section_id) = match kind {
        NodeKind::Page => {
            let stem = winpath::file_stem(&rel);
            let text = read_text(&path, &rel)?;
            match frontmatter::parse_document(&text) {
                Ok(document) => match document.frontmatter {
                    Some(frontmatter) => (
                        if frontmatter.title.trim().is_empty() {
                            stem
                        } else {
                            frontmatter.title
                        },
                        Some(frontmatter.id),
                        None,
                        None,
                    ),
                    None => (stem, None, None, None),
                },
                Err(_) => (stem, None, None, None),
            }
        }
        NodeKind::Section => {
            let meta = read_node_meta(&path.join(SECTION_FILE));
            (
                meta.as_ref()
                    .map(|meta| meta.name.clone())
                    .filter(|name| !name.trim().is_empty())
                    .unwrap_or_else(|| winpath::file_stem(&rel)),
                None,
                None,
                meta.map(|meta| meta.id),
            )
        }
        NodeKind::Notebook => {
            let meta = read_node_meta(&path.join(NOTEBOOK_FILE));
            (
                meta.as_ref()
                    .map(|meta| meta.name.clone())
                    .filter(|name| !name.trim().is_empty())
                    .unwrap_or_else(|| winpath::file_stem(&rel)),
                None,
                meta.map(|meta| meta.id),
                None,
            )
        }
    };

    let entry_id = ulid::Ulid::new().to_string();
    let entry_rel = format!("{TRASH_DIR}/{entry_id}");
    let entry_dir = storage.resolve(&entry_rel)?;
    let payload = entry_dir.join("payload");
    std::fs::create_dir_all(&payload).map_err(|err| StorageError::io_rel(&entry_rel, &err))?;

    let deleted_at = now_iso();
    let trash_meta = TrashMetaFile {
        schema_version: NODE_SCHEMA_VERSION,
        id: entry_id.clone(),
        kind,
        title: title.clone(),
        original_rel_path: rel.clone(),
        deleted_at: deleted_at.clone(),
        page_id: page_id.clone(),
        notebook_id,
        section_id,
    };
    let meta_bytes = serde_json::to_vec_pretty(&trash_meta).map_err(|err| {
        StorageError::internal(format!("failed to serialize trash metadata: {err}"))
    })?;
    write_bytes(
        &entry_dir.join("meta.json"),
        &meta_bytes,
        &format!("{entry_rel}/meta.json"),
    )?;

    match kind {
        NodeKind::Page => {
            let page_file = path
                .file_name()
                .and_then(|value| value.to_str())
                .map(|value| value.to_string());
            move_member_into(&path, &payload, &rel)?;
            if let (Some(parent), Some(file_name)) =
                (winpath::parent_rel(&rel), page_file.as_deref())
            {
                if let Err(err) = remove_page_order(storage, &parent, file_name) {
                    log_index_error("page deleted", err);
                }
            }
            if let Some(page_id) = page_id.as_deref() {
                move_page_assets(storage, page_id, &payload);
            }
            if let Some(page_id) = page_id.as_deref() {
                if let Err(err) = storage.index_remove_page(page_id) {
                    log_index_error("page deleted", err);
                }
            }
        }
        _ => {
            move_member_into(&path, &payload, &rel)?;
            if let Err(err) = storage.index_remove_under(&rel) {
                log_index_error("node deleted", err);
            }
        }
    }

    Ok(TrashEntry {
        id: entry_id,
        kind,
        title,
        original_rel_path: rel,
        deleted_at,
        broken: false,
    })
}

fn move_member_into(source: &Path, payload: &Path, rel: &str) -> Result<(), StorageError> {
    let name = source
        .file_name()
        .ok_or_else(|| StorageError::invalid_path(rel.to_string()))?;
    let target = payload.join(name);
    atomic::move_no_replace(source, &target).map_err(|err| StorageError::io_rel(rel, &err))
}

fn move_page_assets(storage: &Storage, page_id: &str, payload: &Path) {
    for (folder, label) in [(".sujian/assets", "assets"), (".sujian/history", "history")] {
        let source_rel = format!("{folder}/{page_id}");
        let Ok(source) = storage.resolve(&source_rel) else {
            continue;
        };
        if !source.is_dir() {
            continue;
        }
        let target = payload.join(label);
        if let Err(err) = std::fs::create_dir_all(&target) {
            eprintln!("sujian: failed to prepare trash payload for {page_id}: {err}");
            continue;
        }
        if let Err(err) = atomic::move_no_replace(&source, &target.join(page_id)) {
            eprintln!("sujian: failed to move {source_rel} into trash: {err}");
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use tempfile::TempDir;

    use super::{
        create_notebook, create_page, create_section, delete_node, move_node, move_page, read_page,
        read_tree, rename_node, save_page,
    };
    use crate::model::NodeKind;
    use crate::storage::Storage;

    fn workspace() -> (TempDir, Arc<Storage>) {
        let temp = TempDir::new().expect("temp dir");
        let root = temp.path().join("我的笔记");
        std::fs::create_dir_all(root.join(".sujian").join("assets")).expect("assets");
        std::fs::create_dir_all(root.join(".sujian").join("history")).expect("history");
        std::fs::create_dir_all(root.join(".sujian").join("trash")).expect("trash");
        let storage = Storage::open(root).expect("open storage");
        storage.rebuild_index().expect("rebuild index");
        (temp, Arc::new(storage))
    }

    fn section(storage: &Storage) -> String {
        let notebook = create_notebook(storage, "工作").expect("notebook");
        let section = create_section(storage, &notebook.rel_path, "项目").expect("section");
        section.rel_path
    }

    #[test]
    fn creates_chinese_tree_and_default_page_names() {
        let (_temp, storage) = workspace();
        let section_rel = section(&storage);
        assert_eq!(section_rel, "工作/项目");
        assert!(storage.root().join("工作").join("notebook.json").is_file());
        assert!(storage
            .root()
            .join("工作")
            .join("项目")
            .join("section.json")
            .is_file());

        let first = create_page(&storage, &section_rel, None).expect("first page");
        assert_eq!(first.title, "未命名");
        assert_eq!(first.rel_path, "工作/项目/未命名.md");
        assert!(!first.created.is_empty());
        assert_eq!(first.created, first.updated);

        let second = create_page(&storage, &section_rel, None).expect("second page");
        assert_eq!(second.rel_path, "工作/项目/未命名 (2).md");

        let named =
            create_page(&storage, &section_rel, Some("需求评审：初稿")).expect("named page");
        assert_eq!(named.title, "需求评审：初稿");
        assert_eq!(named.rel_path, "工作/项目/需求评审：初稿.md");
        assert!(storage
            .root()
            .join("工作")
            .join("项目")
            .join("需求评审：初稿.md")
            .is_file());

        let reserved = create_page(&storage, &section_rel, Some("CON")).expect("reserved page");
        assert_eq!(reserved.rel_path, "工作/项目/_CON.md");
    }

    #[test]
    fn saves_body_and_keeps_created_and_id() {
        let (_temp, storage) = workspace();
        let section_rel = section(&storage);
        let created = create_page(&storage, &section_rel, Some("需求评审")).expect("page");
        let read = read_page(&storage, &created.rel_path).expect("read");
        assert_eq!(read.body, "");

        let saved = save_page(&storage, &created.rel_path, "第一行\n第二行").expect("save");
        assert_eq!(saved.id, created.id);
        assert_eq!(saved.created, created.created);
        assert_ne!(saved.updated, created.updated);

        let read = read_page(&storage, &created.rel_path).expect("read saved");
        assert_eq!(read.body, "第一行\n第二行\n");
        let text = std::fs::read_to_string(storage.root().join("工作/项目/需求评审.md"))
            .expect("read file");
        assert!(text.starts_with("---\nid: "));
        assert!(text.contains("\n---\n\n第一行\n第二行\n"));

        let again = save_page(&storage, &created.rel_path, "第一行\n第二行").expect("save same");
        assert_eq!(again.updated, saved.updated);
        assert_eq!(again.created, created.created);
    }

    #[test]
    fn renames_page_file_and_updates_index() {
        let (_temp, storage) = workspace();
        let section_rel = section(&storage);
        let page = create_page(&storage, &section_rel, Some("需求评审")).expect("page");
        save_page(&storage, &page.rel_path, "评审要点").expect("save");

        let renamed =
            rename_node(&storage, &page.rel_path, NodeKind::Page, "方案评审").expect("rename");
        assert_eq!(renamed.rel_path, "工作/项目/方案评审.md");
        assert_eq!(renamed.id, page.id);
        assert!(!storage.root().join("工作/项目/需求评审.md").exists());
        assert!(storage.root().join("工作/项目/方案评审.md").is_file());

        let read = read_page(&storage, &renamed.rel_path).expect("read");
        assert_eq!(read.meta.title, "方案评审");
        assert_eq!(read.body, "评审要点\n");

        let found = storage.search("方案", 10, 0).expect("search");
        assert_eq!(found.total, 1);
        assert_eq!(found.hits[0].id, page.id);
    }

    #[test]
    fn moves_page_and_suffixes_conflicting_names() {
        let (_temp, storage) = workspace();
        let section_rel = section(&storage);
        let other = create_section(&storage, "工作", "归档").expect("second section");
        let page = create_page(&storage, &section_rel, Some("需求评审")).expect("page");
        let before = save_page(&storage, &page.rel_path, "正文").expect("save");
        let sibling = create_page(&storage, &other.rel_path, Some("需求评审")).expect("sibling");

        let moved = move_page(&storage, &page.rel_path, &other.rel_path).expect("move");
        assert_eq!(moved.rel_path, "工作/归档/需求评审 (2).md");
        assert_eq!(moved.id, page.id);
        assert_eq!(moved.updated, before.updated);
        assert_eq!(moved.created, before.created);
        assert!(storage.root().join("工作/归档/需求评审.md").is_file());
        assert!(storage.root().join("工作/归档/需求评审 (2).md").is_file());
        assert_eq!(sibling.rel_path, "工作/归档/需求评审.md");
    }

    #[test]
    fn deletes_page_into_trash_and_removes_it_from_index() {
        let (_temp, storage) = workspace();
        let section_rel = section(&storage);
        let page = create_page(&storage, &section_rel, Some("待删除页")).expect("page");
        save_page(&storage, &page.rel_path, "需要删除的正文").expect("save");

        let entry = delete_node(&storage, &page.rel_path, NodeKind::Page).expect("delete");
        assert_eq!(entry.kind, NodeKind::Page);
        assert_eq!(entry.original_rel_path, page.rel_path);
        assert!(!storage.root().join("工作/项目/待删除页.md").exists());

        let entry_dir = storage.root().join(".sujian").join("trash").join(&entry.id);
        assert!(entry_dir.join("meta.json").is_file());
        assert!(entry_dir.join("payload").join("待删除页.md").is_file());

        let found = storage.search("删除的正文", 10, 0).expect("search");
        assert_eq!(found.total, 0);
    }

    #[test]
    fn delete_moves_page_assets_into_trash_payload() {
        let (_temp, storage) = workspace();
        let section_rel = section(&storage);
        let page = create_page(&storage, &section_rel, Some("带图页")).expect("page");
        let asset_dir = storage.root().join(".sujian").join("assets").join(&page.id);
        std::fs::create_dir_all(&asset_dir).expect("asset dir");
        std::fs::write(asset_dir.join("图.png"), b"png").expect("asset file");

        let entry = delete_node(&storage, &page.rel_path, NodeKind::Page).expect("delete");
        assert!(!asset_dir.exists());
        assert!(storage
            .root()
            .join(".sujian")
            .join("trash")
            .join(&entry.id)
            .join("payload")
            .join("assets")
            .join(&page.id)
            .join("图.png")
            .is_file());
    }

    #[test]
    fn renames_and_deletes_sections_with_index_updates() {
        let (_temp, storage) = workspace();
        let section_rel = section(&storage);
        let page = create_page(&storage, &section_rel, Some("记录")).expect("page");
        save_page(&storage, &page.rel_path, "分区内的内容").expect("save");

        let renamed = rename_node(&storage, &section_rel, NodeKind::Section, "项目二")
            .expect("rename section");
        assert_eq!(renamed.rel_path, "工作/项目二");
        let moved_page = read_page(&storage, "工作/项目二/记录.md").expect("read moved page");
        assert_eq!(moved_page.meta.section, "项目二");
        let found = storage.search("分区内的内容", 10, 0).expect("search");
        assert_eq!(found.total, 1);
        assert_eq!(found.hits[0].rel_path, "工作/项目二/记录.md");

        let entry = delete_node(&storage, &renamed.rel_path, NodeKind::Section).expect("delete");
        assert!(!storage.root().join("工作/项目二").exists());
        assert!(storage
            .root()
            .join(".sujian/trash")
            .join(&entry.id)
            .join("payload/项目二")
            .is_dir());
        let found = storage
            .search("分区内的内容", 10, 0)
            .expect("search after delete");
        assert_eq!(found.total, 0);
    }

    #[test]
    fn renames_notebook_at_workspace_root() {
        let (_temp, storage) = workspace();
        let notebook = create_notebook(&storage, "工作").expect("notebook");
        create_section(&storage, &notebook.rel_path, "项目").expect("section");

        let renamed = rename_node(&storage, &notebook.rel_path, NodeKind::Notebook, "生活")
            .expect("rename notebook");
        assert_eq!(renamed.rel_path, "生活");
        assert!(storage.root().join("生活").join("notebook.json").is_file());
        assert!(storage
            .root()
            .join("生活")
            .join("项目")
            .join("section.json")
            .is_file());
        assert!(!storage.root().join("工作").exists());

        let tree = read_tree(&storage).expect("tree");
        assert_eq!(tree.len(), 1);
        assert_eq!(tree[0].name, "生活");
        assert_eq!(tree[0].sections[0].name, "项目");
    }

    #[test]
    fn concurrent_saves_never_produce_a_partial_page() {
        let (_temp, storage) = workspace();
        let section_rel = section(&storage);
        let page = create_page(&storage, &section_rel, Some("并发保存")).expect("page");

        let bodies: Vec<String> = (0..8)
            .map(|index| format!("并发正文 {index}\n{}", "内容".repeat(500)))
            .collect();

        std::thread::scope(|scope| {
            for body in &bodies {
                let storage = Arc::clone(&storage);
                let rel = page.rel_path.clone();
                scope.spawn(move || {
                    save_page(&storage, &rel, body).expect("concurrent save");
                });
            }
        });

        let read = read_page(&storage, &page.rel_path).expect("read");
        assert!(bodies
            .iter()
            .any(|body| body.trim_end() == read.body.trim_end()));

        let leftovers = std::fs::read_dir(storage.root().join("工作").join("项目"))
            .expect("read dir")
            .filter_map(Result::ok)
            .filter(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with(".sujian-tmp-")
            })
            .count();
        assert_eq!(leftovers, 0);
    }

    #[test]
    fn rejects_paths_outside_the_workspace() {
        let (_temp, storage) = workspace();
        let error = read_page(&storage, "../../secret.md").expect_err("escape");
        assert_eq!(error.code, crate::storage::error::ErrorCode::InvalidPath);
        let error = create_page(&storage, "../项目", None).expect_err("bad section");
        assert_eq!(error.code, crate::storage::error::ErrorCode::InvalidPath);
    }

    #[test]
    fn moves_pages_across_sections_and_keeps_manual_order() {
        let (_temp, storage) = workspace();
        let section_rel = section(&storage);
        let other = create_section(&storage, "工作", "归档").expect("archive");
        let first = create_page(&storage, &section_rel, Some("甲")).expect("first");
        let second = create_page(&storage, &section_rel, Some("乙")).expect("second");
        let third = create_page(&storage, &section_rel, Some("丙")).expect("third");

        // Move 丙 between 甲 and 乙 inside the same section.
        let moved = move_node(
            &storage,
            &third.rel_path,
            NodeKind::Page,
            Some(&section_rel),
            1,
        )
        .expect("reorder page");
        assert_eq!(moved.rel_path, third.rel_path);

        let tree = read_tree(&storage).expect("tree");
        let titles: Vec<String> = tree[0].sections[0]
            .pages
            .iter()
            .map(|page| page.title.clone())
            .collect();
        assert_eq!(titles, vec!["甲", "丙", "乙"]);

        // Move 甲 into another section at the end.
        let moved = move_node(
            &storage,
            &first.rel_path,
            NodeKind::Page,
            Some(&other.rel_path),
            usize::MAX,
        )
        .expect("move page");
        assert_eq!(moved.rel_path, "工作/归档/甲.md");

        let tree = read_tree(&storage).expect("tree after move");
        assert_eq!(tree[0].sections[0].pages.len(), 2);
        assert_eq!(tree[0].sections[1].pages[0].title, "甲");

        // Deleting a page removes it from the persisted manual order.
        delete_node(&storage, &second.rel_path, NodeKind::Page).expect("delete page");
        let tree = read_tree(&storage).expect("tree after delete");
        let titles: Vec<String> = tree[0].sections[0]
            .pages
            .iter()
            .map(|page| page.title.clone())
            .collect();
        assert_eq!(titles, vec!["丙"]);
    }

    #[test]
    fn moves_sections_between_notebooks_and_reorders_notebooks() {
        let (_temp, storage) = workspace();
        let first_notebook = create_notebook(&storage, "甲本").expect("first notebook");
        let second_notebook = create_notebook(&storage, "乙本").expect("second notebook");
        let moved_section =
            create_section(&storage, &first_notebook.rel_path, "项目").expect("section");
        let page = create_page(&storage, &moved_section.rel_path, Some("页")).expect("page");

        let moved = move_node(
            &storage,
            &moved_section.rel_path,
            NodeKind::Section,
            Some(&second_notebook.rel_path),
            0,
        )
        .expect("move section");
        assert_eq!(moved.rel_path, "乙本/项目");

        let tree = read_tree(&storage).expect("tree");
        assert_eq!(tree[1].sections[0].rel_path, "乙本/项目");
        assert_eq!(tree[1].sections[0].pages[0].rel_path, "乙本/项目/页.md");
        assert!(read_page(&storage, &page.rel_path).is_err());
        assert!(read_page(&storage, "乙本/项目/页.md").is_ok());

        move_node(
            &storage,
            &second_notebook.rel_path,
            NodeKind::Notebook,
            None,
            0,
        )
        .expect("reorder notebooks");
        let tree = read_tree(&storage).expect("tree reordered");
        assert_eq!(tree[0].rel_path, "乙本");
    }
}
