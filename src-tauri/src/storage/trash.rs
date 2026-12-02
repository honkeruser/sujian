use std::path::{Path, PathBuf};

use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};

use crate::fsx::{atomic, winpath};
use crate::model::{NodeKind, TrashEntry};

use super::error::{ErrorCode, StorageError};
use super::frontmatter;
use super::fs_repo::build_page_meta;
use super::workspace::now_iso;
use super::Storage;

pub const TRASH_DIR: &str = ".sujian/trash";
pub const TRASH_RETENTION_DAYS: i64 = 30;
const TRASH_SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TrashMetaFile {
    #[serde(default = "trash_schema_version")]
    pub(crate) schema_version: u32,
    #[serde(default)]
    pub(crate) id: String,
    pub(crate) kind: NodeKind,
    #[serde(default)]
    pub(crate) title: String,
    pub(crate) original_rel_path: String,
    pub(crate) deleted_at: String,
    #[serde(default)]
    pub(crate) page_id: Option<String>,
    #[serde(default)]
    pub(crate) notebook_id: Option<String>,
    #[serde(default)]
    pub(crate) section_id: Option<String>,
}

fn trash_schema_version() -> u32 {
    TRASH_SCHEMA_VERSION
}

fn trash_missing(id: &str) -> StorageError {
    StorageError::new(
        ErrorCode::TrashEntryMissing,
        "trash entry cannot be restored",
    )
    .with_path(id.to_string())
}

fn valid_entry_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 40 && id.chars().all(|ch| ch.is_ascii_alphanumeric())
}

fn entry_dir(storage: &Storage, entry_id: &str) -> Result<PathBuf, StorageError> {
    if !valid_entry_id(entry_id) {
        return Err(
            StorageError::new(ErrorCode::InvalidPath, "invalid trash entry id")
                .with_path(entry_id.to_string()),
        );
    }
    storage.resolve(&format!("{TRASH_DIR}/{entry_id}"))
}

fn load_meta(dir: &Path) -> Option<TrashMetaFile> {
    let text = std::fs::read_to_string(dir.join("meta.json")).ok()?;
    serde_json::from_str(&text).ok()
}

fn next_child_order(dir: &Path, meta_file: &str) -> i64 {
    let mut highest = 0i64;
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 100;
    };
    for entry in entries.flatten() {
        if !entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false) {
            continue;
        }
        let Ok(text) = std::fs::read_to_string(entry.path().join(meta_file)) else {
            continue;
        };
        let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) else {
            continue;
        };
        if let Some(order) = value.get("order").and_then(|value| value.as_i64()) {
            highest = highest.max(order);
        }
    }
    if highest == 0 {
        100
    } else {
        highest + 100
    }
}

fn write_json(path: &Path, value: &serde_json::Value, rel: &str) -> Result<(), StorageError> {
    let bytes = serde_json::to_vec_pretty(value).map_err(|err| {
        StorageError::internal(format!("failed to serialize node metadata: {err}"))
    })?;
    atomic::write_atomic(path, &bytes).map_err(|err| err.with_path(rel.to_string()))
}

fn ensure_notebook(
    storage: &Storage,
    notebook_rel: &str,
    id: Option<&str>,
) -> Result<PathBuf, StorageError> {
    let dir = storage.resolve(notebook_rel)?;
    if !dir.is_dir() {
        std::fs::create_dir_all(&dir).map_err(|err| StorageError::io_rel(notebook_rel, &err))?;
    }
    let meta_path = dir.join("notebook.json");
    if !meta_path.is_file() {
        let now = now_iso();
        let name = notebook_rel.rsplit('/').next().unwrap_or(notebook_rel);
        let value = serde_json::json!({
            "schemaVersion": TRASH_SCHEMA_VERSION,
            "id": id.map(str::to_string).unwrap_or_else(|| ulid::Ulid::new().to_string()),
            "name": name,
            "icon": "",
            "order": next_child_order(storage.root(), "notebook.json"),
            "created": now,
            "updated": now,
        });
        write_json(&meta_path, &value, &format!("{notebook_rel}/notebook.json"))?;
    }
    Ok(dir)
}

fn ensure_section(
    storage: &Storage,
    notebook_rel: &str,
    section_name: &str,
    id: Option<&str>,
) -> Result<PathBuf, StorageError> {
    let notebook_dir = ensure_notebook(storage, notebook_rel, None)?;
    let section_rel = format!("{notebook_rel}/{section_name}");
    let dir = notebook_dir.join(section_name);
    if !dir.is_dir() {
        std::fs::create_dir_all(&dir).map_err(|err| StorageError::io_rel(&section_rel, &err))?;
    }
    let meta_path = dir.join("section.json");
    if !meta_path.is_file() {
        let now = now_iso();
        let value = serde_json::json!({
            "schemaVersion": TRASH_SCHEMA_VERSION,
            "id": id.map(str::to_string).unwrap_or_else(|| ulid::Ulid::new().to_string()),
            "name": section_name,
            "icon": "",
            "order": next_child_order(&notebook_dir, "section.json"),
            "created": now,
            "updated": now,
            "pageOrder": [],
        });
        write_json(&meta_path, &value, &format!("{section_rel}/section.json"))?;
    }
    Ok(dir)
}

fn payload_member(payload: &Path, expected: &str, want_dir: bool) -> Option<PathBuf> {
    let direct = payload.join(expected);
    if (want_dir && direct.is_dir()) || (!want_dir && direct.is_file()) {
        return Some(direct);
    }
    let entries = std::fs::read_dir(payload).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if want_dir && path.is_dir() {
            return Some(path);
        }
        if !want_dir
            && path.is_file()
            && path
                .extension()
                .and_then(|ext| ext.to_str())
                .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
        {
            return Some(path);
        }
    }
    None
}

fn restore_assets(storage: &Storage, payload: &Path, page_id: Option<&str>) {
    let Some(page_id) = page_id else {
        return;
    };
    for label in ["assets", "history"] {
        let source = payload.join(label).join(page_id);
        if !source.is_dir() {
            continue;
        }
        let Ok(target) = storage.resolve(&format!(".sujian/{label}/{page_id}")) else {
            continue;
        };
        if target.exists() {
            eprintln!("sujian: cannot restore {label} for {page_id}, target already exists");
            continue;
        }
        if let Some(parent) = target.parent() {
            if let Err(err) = std::fs::create_dir_all(parent) {
                eprintln!("sujian: failed to prepare {label} restore for {page_id}: {err}");
                continue;
            }
        }
        if let Err(err) = atomic::move_no_replace(&source, &target) {
            eprintln!("sujian: failed to restore {label} for {page_id}: {err}");
        }
    }
}

fn index_restored_page(storage: &Storage, rel: &str) -> Result<(), StorageError> {
    let path = storage.resolve(rel)?;
    let text = std::fs::read_to_string(&path).map_err(|err| StorageError::io_rel(rel, &err))?;
    let document = frontmatter::parse_document(&text)
        .map_err(|err| StorageError::parse_error(rel.to_string(), err))?;
    let stem = winpath::file_stem(rel);
    let mut meta = document.frontmatter.unwrap_or_default();
    if meta.id.trim().is_empty() {
        meta.id = format!("path:{rel}");
    }
    if meta.title.trim().is_empty() {
        meta.title = stem.clone();
    }
    if meta.created.trim().is_empty() {
        meta.created = now_iso();
    }
    if meta.updated.trim().is_empty() {
        meta.updated = meta.created.clone();
    }
    let page_meta = build_page_meta(rel, &meta, &stem);
    storage.index_page(&page_meta, &document.body)
}

fn remove_entry(entry_dir: &Path, id: &str) {
    if let Err(err) = std::fs::remove_dir_all(entry_dir) {
        eprintln!("sujian: failed to remove trash entry {id}: {err}");
    }
}

fn restore_page(
    storage: &Storage,
    entry: &Path,
    meta: &TrashMetaFile,
    segments: &[String],
) -> Result<String, StorageError> {
    if segments.len() != 3 || !segments[2].to_lowercase().ends_with(".md") {
        return Err(StorageError::invalid_path(&meta.original_rel_path));
    }
    let notebook = segments[0].clone();
    let section = segments[1].clone();
    let file_name = segments[2].clone();
    ensure_notebook(storage, &notebook, meta.notebook_id.as_deref())?;
    let section_dir = ensure_section(storage, &notebook, &section, meta.section_id.as_deref())?;
    let payload = entry.join("payload");
    let source =
        payload_member(&payload, &file_name, false).ok_or_else(|| trash_missing(&meta.id))?;
    let stem = winpath::file_stem(&file_name);
    let target_name = winpath::unique_member_name(&stem, Some("md"), &section_dir);
    let target = section_dir.join(&target_name);
    atomic::move_no_replace(&source, &target)
        .map_err(|err| StorageError::io_rel(&meta.original_rel_path, &err))?;
    restore_assets(storage, &payload, meta.page_id.as_deref());
    let new_rel = format!("{notebook}/{section}/{target_name}");
    if let Err(err) = index_restored_page(storage, &new_rel) {
        eprintln!("sujian: trash restore succeeded but index update failed: {err}");
    }
    remove_entry(entry, &meta.id);
    Ok(new_rel)
}

fn restore_container(
    storage: &Storage,
    entry: &Path,
    meta: &TrashMetaFile,
    segments: &[String],
    kind: NodeKind,
) -> Result<String, StorageError> {
    let payload = entry.join("payload");
    let expected = segments
        .last()
        .ok_or_else(|| StorageError::invalid_path(&meta.original_rel_path))?
        .clone();
    let source =
        payload_member(&payload, &expected, true).ok_or_else(|| trash_missing(&meta.id))?;
    let (parent_dir, parent_rel, name) = match kind {
        NodeKind::Section => {
            if segments.len() != 2 {
                return Err(StorageError::invalid_path(&meta.original_rel_path));
            }
            let notebook = segments[0].clone();
            let dir = ensure_notebook(storage, &notebook, meta.notebook_id.as_deref())?;
            (dir, notebook, segments[1].clone())
        }
        NodeKind::Notebook => {
            if segments.len() != 1 {
                return Err(StorageError::invalid_path(&meta.original_rel_path));
            }
            (
                storage.root().to_path_buf(),
                String::new(),
                segments[0].clone(),
            )
        }
        NodeKind::Page => return Err(StorageError::invalid_path(&meta.original_rel_path)),
    };
    let target_name = winpath::unique_member_name(&name, None, &parent_dir);
    let target = parent_dir.join(&target_name);
    atomic::move_no_replace(&source, &target)
        .map_err(|err| StorageError::io_rel(&meta.original_rel_path, &err))?;
    let new_rel = if parent_rel.is_empty() {
        target_name
    } else {
        format!("{parent_rel}/{target_name}")
    };
    if let Err(err) = storage.reindex_subtree(&new_rel) {
        eprintln!("sujian: trash restore succeeded but index update failed: {err}");
    }
    remove_entry(entry, &meta.id);
    Ok(new_rel)
}

pub fn list(storage: &Storage) -> Result<Vec<TrashEntry>, StorageError> {
    let dir = storage.resolve(TRASH_DIR)?;
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return Ok(Vec::new());
    };
    let mut result = Vec::new();
    for entry in entries.flatten() {
        if !entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false) {
            continue;
        }
        let id = entry.file_name().to_string_lossy().to_string();
        if !valid_entry_id(&id) {
            continue;
        }
        match load_meta(&entry.path()) {
            Some(meta) => result.push(TrashEntry {
                id,
                kind: meta.kind,
                title: meta.title,
                original_rel_path: meta.original_rel_path,
                deleted_at: meta.deleted_at,
                broken: false,
            }),
            None => result.push(TrashEntry {
                id,
                kind: NodeKind::Page,
                title: "无法恢复".to_string(),
                original_rel_path: String::new(),
                deleted_at: String::new(),
                broken: true,
            }),
        }
    }
    result.sort_by(|left, right| right.deleted_at.cmp(&left.deleted_at));
    Ok(result)
}

pub fn restore(storage: &Storage, entry_id: &str) -> Result<String, StorageError> {
    let _write = storage.write_guard();
    let entry = entry_dir(storage, entry_id)?;
    if !entry.is_dir() {
        return Err(trash_missing(entry_id));
    }
    let meta = load_meta(&entry).ok_or_else(|| trash_missing(entry_id))?;
    let segments = winpath::rel_segments(&meta.original_rel_path)?;
    match meta.kind {
        NodeKind::Page => restore_page(storage, &entry, &meta, &segments),
        NodeKind::Section => {
            restore_container(storage, &entry, &meta, &segments, NodeKind::Section)
        }
        NodeKind::Notebook => {
            restore_container(storage, &entry, &meta, &segments, NodeKind::Notebook)
        }
    }
}

pub fn purge(storage: &Storage, entry_id: &str) -> Result<(), StorageError> {
    let _write = storage.write_guard();
    let entry = entry_dir(storage, entry_id)?;
    if !entry.exists() {
        return Ok(());
    }
    std::fs::remove_dir_all(&entry).map_err(|err| StorageError::io_rel(entry_id, &err))
}

pub fn empty(storage: &Storage) -> Result<(), StorageError> {
    let _write = storage.write_guard();
    let dir = storage.resolve(TRASH_DIR)?;
    if !dir.is_dir() {
        return Ok(());
    }
    let entries = std::fs::read_dir(&dir).map_err(|err| StorageError::io_rel(TRASH_DIR, &err))?;
    for entry in entries.flatten() {
        if entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false) {
            std::fs::remove_dir_all(entry.path())
                .map_err(|err| StorageError::io_rel(TRASH_DIR, &err))?;
        }
    }
    Ok(())
}

/// Deletes trash entries older than the retention window; safe to repeat.
pub fn cleanup_expired(storage: &Storage, days: i64) -> Result<usize, StorageError> {
    let dir = storage.resolve(TRASH_DIR)?;
    if !dir.is_dir() {
        return Ok(0);
    }
    let now = Utc::now();
    let entries = std::fs::read_dir(&dir).map_err(|err| StorageError::io_rel(TRASH_DIR, &err))?;
    let mut removed = 0usize;
    for entry in entries.flatten() {
        if !entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false) {
            continue;
        }
        let Some(meta) = load_meta(&entry.path()) else {
            continue;
        };
        let Ok(deleted_at) = DateTime::parse_from_rfc3339(&meta.deleted_at) else {
            continue;
        };
        if now.signed_duration_since(deleted_at.with_timezone(&Utc)) > Duration::days(days)
            && std::fs::remove_dir_all(entry.path()).is_ok()
        {
            removed += 1;
        }
    }
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use chrono::{Duration, Utc};
    use tempfile::TempDir;

    use super::{cleanup_expired, empty, list, purge, restore};
    use crate::model::NodeKind;
    use crate::storage::fs_repo::{
        create_notebook, create_page, create_section, delete_node, read_page, save_page,
    };
    use crate::storage::Storage;

    fn workspace() -> (TempDir, Storage) {
        let temp = TempDir::new().expect("temp dir");
        let root = temp.path().join("我的笔记");
        std::fs::create_dir_all(root.join(".sujian").join("assets")).expect("assets");
        std::fs::create_dir_all(root.join(".sujian").join("history")).expect("history");
        std::fs::create_dir_all(root.join(".sujian").join("trash")).expect("trash");
        let storage = Storage::open(root).expect("open storage");
        (temp, storage)
    }

    fn seeded_page(storage: &Storage) -> String {
        let notebook = create_notebook(storage, "工作").expect("notebook");
        let section = create_section(storage, &notebook.rel_path, "项目").expect("section");
        let page = create_page(storage, &section.rel_path, Some("需求")).expect("page");
        save_page(storage, &page.rel_path, "回收站中的内容").expect("save");
        page.rel_path
    }

    fn rewrite_deleted_at(entry_id: &str, storage: &Storage, days: i64) {
        let meta_path = storage
            .root()
            .join(".sujian")
            .join("trash")
            .join(entry_id)
            .join("meta.json");
        let text = std::fs::read_to_string(&meta_path).expect("meta");
        let mut value: serde_json::Value = serde_json::from_str(&text).expect("json");
        value["deletedAt"] =
            serde_json::Value::String((Utc::now() - Duration::days(days)).to_rfc3339());
        std::fs::write(
            &meta_path,
            serde_json::to_vec_pretty(&value).expect("bytes"),
        )
        .expect("write");
    }

    #[test]
    fn restores_deleted_page_to_its_original_location() {
        let (_temp, storage) = workspace();
        let rel = seeded_page(&storage);
        let entry = delete_node(&storage, &rel, NodeKind::Page).expect("delete");
        assert!(list(&storage).expect("list").len() == 1);
        let restored = restore(&storage, &entry.id).expect("restore");
        assert_eq!(restored, rel);
        assert_eq!(
            read_page(&storage, &rel).expect("read").body.trim(),
            "回收站中的内容"
        );
        assert!(list(&storage).expect("list").is_empty());
    }

    #[test]
    fn restores_deleted_section_with_pages() {
        let (_temp, storage) = workspace();
        let rel = seeded_page(&storage);
        let section_rel = rel.rsplit_once('/').expect("section").0.to_string();
        let entry = delete_node(&storage, &section_rel, NodeKind::Section).expect("delete");
        let restored = restore(&storage, &entry.id).expect("restore");
        assert_eq!(restored, section_rel);
        assert_eq!(
            read_page(&storage, &rel).expect("read").body.trim(),
            "回收站中的内容"
        );
    }

    #[test]
    fn purges_single_entries_and_empties_the_bin_idempotently() {
        let (_temp, storage) = workspace();
        let rel = seeded_page(&storage);
        let entry = delete_node(&storage, &rel, NodeKind::Page).expect("delete");
        purge(&storage, &entry.id).expect("purge");
        purge(&storage, &entry.id).expect("purge again");
        assert!(list(&storage).expect("list").is_empty());

        let other = seeded_page(&storage);
        let entry = delete_node(&storage, &other, NodeKind::Page).expect("delete again");
        assert!(!list(&storage).expect("list").is_empty());
        empty(&storage).expect("empty");
        empty(&storage).expect("empty again");
        assert!(list(&storage).expect("list").is_empty());
        let _ = entry;
    }

    #[test]
    fn reports_broken_entries_and_rejects_restore() {
        let (_temp, storage) = workspace();
        let broken = storage
            .root()
            .join(".sujian")
            .join("trash")
            .join("BROKENENTRY0000000000000000");
        std::fs::create_dir_all(&broken).expect("broken dir");
        std::fs::write(broken.join("meta.json"), b"not json").expect("meta");
        let entries = list(&storage).expect("list");
        assert_eq!(entries.len(), 1);
        assert!(entries[0].broken);
        assert!(restore(&storage, &entries[0].id).is_err());
        purge(&storage, &entries[0].id).expect("purge");
        assert!(list(&storage).expect("list").is_empty());
    }

    #[test]
    fn removes_entries_older_than_thirty_days_idempotently() {
        let (_temp, storage) = workspace();
        let rel = seeded_page(&storage);
        let entry = delete_node(&storage, &rel, NodeKind::Page).expect("delete");
        rewrite_deleted_at(&entry.id, &storage, 31);
        assert_eq!(cleanup_expired(&storage, 30).expect("cleanup"), 1);
        assert_eq!(cleanup_expired(&storage, 30).expect("cleanup again"), 0);
        assert!(list(&storage).expect("list").is_empty());
    }
}
