use std::path::{Path, PathBuf};

use chrono::{DateTime, Duration, SecondsFormat, TimeZone, Utc};
use sha2::{Digest, Sha256};

use crate::fsx::{atomic, winpath};
use crate::model::{HistoryEntry, HistoryPreview, PageMeta};

use super::error::{ErrorCode, StorageError};
use super::frontmatter;
use super::fs_repo::{build_page_meta, normalize_page_rel};
use super::workspace::now_iso;
use super::Storage;

pub const HISTORY_ROOT: &str = ".sujian/history";
const SNAPSHOT_INTERVAL_MINUTES: i64 = 5;
const MAX_VERSIONS_PER_PAGE: usize = 50;
const MAX_AGE_DAYS: i64 = 30;
const VERSION_STAMP_LEN: usize = 19;
const VERSION_HASH_LEN: usize = 8;

#[derive(Debug, Clone)]
struct SnapshotFile {
    path: PathBuf,
    name: String,
    created_at: DateTime<Utc>,
    size_bytes: u64,
}

fn rfc3339(time: DateTime<Utc>) -> String {
    time.to_rfc3339_opts(SecondsFormat::Millis, true)
}

fn content_hash(content: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(content.as_bytes());
    let digest = hasher.finalize();
    digest
        .iter()
        .take(4)
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn page_dir_name(page_id: &str) -> String {
    let is_plain = !page_id.is_empty()
        && page_id.len() <= 64
        && page_id
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_');
    if is_plain {
        page_id.to_string()
    } else {
        format!("p-{}", content_hash(page_id))
    }
}

fn parser_stamp(stamp: &str) -> Option<DateTime<Utc>> {
    if !stamp.is_ascii()
        || stamp.len() != VERSION_STAMP_LEN
        || !stamp.ends_with('Z')
        || stamp.as_bytes()[8] != b'T'
    {
        return None;
    }
    let date = &stamp[0..8];
    let time = &stamp[9..15];
    let millis = &stamp[15..18];
    let naive =
        chrono::NaiveDateTime::parse_from_str(&format!("{date}T{time}"), "%Y%m%dT%H%M%S").ok()?;
    let millis: i64 = millis.parse().ok()?;
    Some(Utc.from_utc_datetime(&naive) + Duration::milliseconds(millis))
}

fn parse_snapshot_time(name: &str) -> Option<DateTime<Utc>> {
    let stem = name.strip_suffix(".md")?;
    let (stamp, hash) = stem.split_once('-')?;
    if hash.len() != VERSION_HASH_LEN || !hash.chars().all(|ch| ch.is_ascii_hexdigit()) {
        return None;
    }
    parser_stamp(stamp)
}

fn is_snapshot_name(name: &str) -> bool {
    parse_snapshot_time(name).is_some()
}

fn history_dir(storage: &Storage, page_id: &str) -> Result<PathBuf, StorageError> {
    storage.resolve(&format!("{HISTORY_ROOT}/{}", page_dir_name(page_id)))
}

fn snapshot_files_in_dir(dir: &Path) -> Vec<SnapshotFile> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut files = Vec::new();
    for entry in entries.flatten() {
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        let Some(created_at) = parse_snapshot_time(&name) else {
            continue;
        };
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        if !metadata.is_file() {
            continue;
        }
        files.push(SnapshotFile {
            path: entry.path(),
            name,
            created_at,
            size_bytes: metadata.len(),
        });
    }
    files.sort_by(|left, right| {
        left.created_at
            .cmp(&right.created_at)
            .then_with(|| left.name.cmp(&right.name))
    });
    files
}

fn snapshot_files(storage: &Storage, page_id: &str) -> Result<Vec<SnapshotFile>, StorageError> {
    let dir = history_dir(storage, page_id)?;
    Ok(snapshot_files_in_dir(&dir))
}

fn is_cjk(ch: char) -> bool {
    matches!(
        ch as u32,
        0x3400..=0x4DBF | 0x4E00..=0x9FFF | 0xF900..=0xFAFF | 0x20000..=0x2FA1F
    )
}

fn count_text(text: &str) -> (u64, u64) {
    let mut words = 0u64;
    let mut in_word = false;
    for ch in text.chars() {
        if is_cjk(ch) {
            words += 1;
            in_word = false;
        } else if ch.is_ascii_alphanumeric() {
            if !in_word {
                words += 1;
                in_word = true;
            }
        } else {
            in_word = false;
        }
    }
    let chars = text.chars().filter(|ch| !ch.is_whitespace()).count() as u64;
    (words, chars)
}

fn count_body(text: &str) -> Result<(u64, u64), StorageError> {
    let document = frontmatter::parse_document(text)
        .map_err(|err| StorageError::parse_error(HISTORY_ROOT, err))?;
    Ok(count_text(&document.body))
}

fn entry_from_file(file: SnapshotFile) -> Option<HistoryEntry> {
    let text = std::fs::read_to_string(&file.path).ok()?;
    let (word_count, char_count) = count_body(&text).unwrap_or_else(|_| count_text(&text));
    Some(HistoryEntry {
        version_id: file.name,
        created_at: rfc3339(file.created_at),
        size_bytes: file.size_bytes,
        word_count,
        char_count,
    })
}

fn cleanup_page_dir(dir: &Path, now: DateTime<Utc>) {
    let files = snapshot_files_in_dir(dir);
    let excess = files.len().saturating_sub(MAX_VERSIONS_PER_PAGE);
    let cutoff = now - Duration::days(MAX_AGE_DAYS);
    for (index, file) in files.iter().enumerate() {
        if index < excess || file.created_at < cutoff {
            if let Err(err) = std::fs::remove_file(&file.path) {
                eprintln!(
                    "sujian: failed to remove old history snapshot {}: {err}",
                    file.name
                );
            }
        }
    }
}

/// Removes expired or excess snapshots and is safe to run repeatedly.
pub fn cleanup_all(storage: &Storage) -> Result<(), StorageError> {
    let dir = storage.resolve(HISTORY_ROOT)?;
    if !dir.is_dir() {
        return Ok(());
    }
    let now = Utc::now();
    let entries =
        std::fs::read_dir(&dir).map_err(|err| StorageError::io_rel(HISTORY_ROOT, &err))?;
    for entry in entries.flatten() {
        if entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false) {
            cleanup_page_dir(&entry.path(), now);
        }
    }
    Ok(())
}

/// Lists snapshots newest first, skipping files that cannot be parsed.
pub fn list(storage: &Storage, page_id: &str) -> Result<Vec<HistoryEntry>, StorageError> {
    let mut files = snapshot_files(storage, page_id)?;
    files.sort_by_key(|file| std::cmp::Reverse(file.created_at));
    let mut entries = Vec::with_capacity(files.len());
    for file in files {
        if let Some(entry) = entry_from_file(file) {
            entries.push(entry);
        }
    }
    Ok(entries)
}

fn read_snapshot(
    storage: &Storage,
    page_id: &str,
    version_id: &str,
) -> Result<(String, DateTime<Utc>, PathBuf), StorageError> {
    if !is_snapshot_name(version_id) {
        return Err(
            StorageError::new(ErrorCode::InvalidPath, "invalid history version id")
                .with_path(version_id.to_string()),
        );
    }
    let created_at = parse_snapshot_time(version_id).ok_or_else(|| {
        StorageError::new(ErrorCode::InvalidPath, "invalid history version id")
            .with_path(version_id.to_string())
    })?;
    let dir = history_dir(storage, page_id)?;
    let path = dir.join(version_id);
    if !path.is_file() {
        return Err(
            StorageError::new(ErrorCode::NotFound, "history version does not exist")
                .with_path(version_id.to_string()),
        );
    }
    let text =
        std::fs::read_to_string(&path).map_err(|err| StorageError::io_rel(version_id, &err))?;
    Ok((text, created_at, path))
}

pub fn read(
    storage: &Storage,
    page_id: &str,
    version_id: &str,
) -> Result<HistoryPreview, StorageError> {
    let (text, created_at, _) = read_snapshot(storage, page_id, version_id)?;
    let document = frontmatter::parse_document(&text)
        .map_err(|err| StorageError::parse_error(version_id.to_string(), err))?;
    let title = document
        .frontmatter
        .as_ref()
        .map(|frontmatter| frontmatter.title.clone())
        .unwrap_or_default();
    Ok(HistoryPreview {
        version_id: version_id.to_string(),
        created_at: rfc3339(created_at),
        title,
        body: document.body,
    })
}

fn page_id_for(frontmatter: Option<&super::frontmatter::Frontmatter>, rel: &str) -> String {
    match frontmatter {
        Some(value) if !value.id.trim().is_empty() => value.id.clone(),
        _ => format!("path:{rel}"),
    }
}

/// Writes a snapshot when the content changed and the throttle allows it.
///
/// The caller must hold the storage write lock.
pub fn maybe_snapshot(
    storage: &Storage,
    page_id: &str,
    content: &str,
    now: DateTime<Utc>,
    force: bool,
) -> Result<Option<HistoryEntry>, StorageError> {
    let dir = history_dir(storage, page_id)?;
    let files = snapshot_files_in_dir(&dir);
    if let Some(last) = files.last() {
        if let Ok(existing) = std::fs::read_to_string(&last.path) {
            if existing == content {
                return Ok(None);
            }
        }
        if !force
            && now.signed_duration_since(last.created_at)
                < Duration::minutes(SNAPSHOT_INTERVAL_MINUTES)
        {
            return Ok(None);
        }
    }

    let dir_rel = format!("{HISTORY_ROOT}/{}", page_dir_name(page_id));
    std::fs::create_dir_all(&dir).map_err(|err| StorageError::io_rel(&dir_rel, &err))?;
    let name = format!(
        "{}-{}.md",
        now.format("%Y%m%dT%H%M%S%3fZ"),
        content_hash(content)
    );
    let path = dir.join(&name);
    atomic::write_atomic(&path, content.as_bytes())
        .map_err(|err| err.with_path(dir_rel.clone()))?;
    cleanup_page_dir(&dir, now);

    let size_bytes = std::fs::metadata(&path)
        .map(|metadata| metadata.len())
        .unwrap_or(content.len() as u64);
    let (word_count, char_count) = count_body(content).unwrap_or_else(|_| count_text(content));
    Ok(Some(HistoryEntry {
        version_id: name,
        created_at: rfc3339(now),
        size_bytes,
        word_count,
        char_count,
    }))
}

/// Captures the current page content, ignoring the five-minute throttle.
pub fn create_snapshot(
    storage: &Storage,
    rel_path: &str,
) -> Result<Option<HistoryEntry>, StorageError> {
    let _write = storage.write_guard();
    let rel = normalize_page_rel(rel_path)?;
    let path = storage.resolve(&rel)?;
    if !path.is_file() {
        return Err(StorageError::not_found(rel, "page does not exist"));
    }
    let text = std::fs::read_to_string(&path).map_err(|err| StorageError::io_rel(&rel, &err))?;
    let document = frontmatter::parse_document(&text)
        .map_err(|err| StorageError::parse_error(rel.clone(), err))?;
    let page_id = page_id_for(document.frontmatter.as_ref(), &rel);
    maybe_snapshot(storage, &page_id, &text, Utc::now(), true)
}

/// Restores a snapshot after first archiving the current content.
pub fn restore(
    storage: &Storage,
    rel_path: &str,
    version_id: &str,
) -> Result<PageMeta, StorageError> {
    let _write = storage.write_guard();
    let rel = normalize_page_rel(rel_path)?;
    let path = storage.resolve(&rel)?;
    if !path.is_file() {
        return Err(StorageError::not_found(rel, "page does not exist"));
    }
    let current_text =
        std::fs::read_to_string(&path).map_err(|err| StorageError::io_rel(&rel, &err))?;
    let current_document = frontmatter::parse_document(&current_text)
        .map_err(|err| StorageError::parse_error(rel.clone(), err))?;
    let stem = winpath::file_stem(&rel);
    let mut current = current_document.frontmatter.unwrap_or_default();
    let page_id = page_id_for(Some(&current), &rel);
    if current.title.trim().is_empty() {
        current.title = stem.clone();
    }
    if current.created.trim().is_empty() {
        current.created = now_iso();
    }
    if current.updated.trim().is_empty() {
        current.updated = current.created.clone();
    }

    let (version_text, _, _) = read_snapshot(storage, &page_id, version_id)?;
    // Read the target before archiving: archiving can prune the oldest snapshot.
    let _ = maybe_snapshot(storage, &page_id, &current_text, Utc::now(), true)?;
    let version_document = frontmatter::parse_document(&version_text)
        .map_err(|err| StorageError::parse_error(version_id.to_string(), err))?;
    let mut restored = version_document
        .frontmatter
        .unwrap_or_else(|| current.clone());
    if restored.title.trim().is_empty() {
        restored.title = current.title.clone();
    }
    if restored.created.trim().is_empty() {
        restored.created = current.created.clone();
    }
    restored.id = page_id;
    restored.updated = now_iso();

    let rendered = frontmatter::render_document(&restored, &version_document.body)
        .map_err(|err| StorageError::parse_error(rel.clone(), err))?;
    atomic::write_atomic(&path, rendered.as_bytes()).map_err(|err| err.with_path(rel.clone()))?;
    let meta = build_page_meta(&rel, &restored, &stem);
    if let Err(err) = storage.index_page(&meta, &version_document.body) {
        eprintln!("sujian: history restored but index update failed: {err}");
    }
    Ok(meta)
}

#[cfg(test)]
mod tests {
    use chrono::{Duration, Utc};
    use tempfile::TempDir;

    use super::{cleanup_all, list, maybe_snapshot, parse_snapshot_time, read, restore};
    use crate::storage::fs_repo::{
        create_notebook, create_page, create_section, read_page, save_page,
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

    fn page(storage: &Storage) -> String {
        let notebook = create_notebook(storage, "工作").expect("notebook");
        let section = create_section(storage, &notebook.rel_path, "项目").expect("section");
        create_page(storage, &section.rel_path, Some("需求"))
            .expect("page")
            .rel_path
    }

    #[test]
    fn parses_snapshot_names() {
        let time = parse_snapshot_time("20261201T080211004Z-a1b2c3d4.md").expect("time");
        assert_eq!(time.to_rfc3339(), "2026-12-01T08:02:11.004+00:00");
        assert!(parse_snapshot_time("../../escape.md").is_none());
        assert!(parse_snapshot_time("20261201T080211004Z.md").is_none());
    }

    #[test]
    fn throttles_automatic_snapshots_but_honours_force() {
        let (_temp, storage) = workspace();
        let rel = page(&storage);
        let now = Utc::now();
        let first = maybe_snapshot(&storage, "page-1", "first", now, false).expect("first");
        assert!(first.is_some());
        let second = maybe_snapshot(
            &storage,
            "page-1",
            "second",
            now + Duration::minutes(1),
            false,
        )
        .expect("second");
        assert!(second.is_none());
        let forced = maybe_snapshot(
            &storage,
            "page-1",
            "second",
            now + Duration::minutes(2),
            true,
        )
        .expect("forced");
        assert!(forced.is_some());
        let later = maybe_snapshot(
            &storage,
            "page-1",
            "third",
            now + Duration::minutes(8),
            false,
        )
        .expect("later");
        assert!(later.is_some());
        assert_eq!(list(&storage, "page-1").expect("list").len(), 3);
        let _ = rel;
    }

    #[test]
    fn keeps_only_fifty_versions_per_page() {
        let (_temp, storage) = workspace();
        let now = Utc::now();
        for index in 0..55 {
            let content = format!("version {index}");
            maybe_snapshot(
                &storage,
                "page-1",
                &content,
                now + Duration::minutes(index * 6),
                false,
            )
            .expect("snapshot");
        }
        assert_eq!(list(&storage, "page-1").expect("list").len(), 50);
    }

    #[test]
    fn cleanup_is_idempotent_and_drops_expired_versions() {
        let (_temp, storage) = workspace();
        let now = Utc::now();
        maybe_snapshot(&storage, "page-1", "old", now - Duration::days(31), true)
            .expect("old snapshot");
        maybe_snapshot(&storage, "page-1", "new", now, true).expect("new snapshot");
        cleanup_all(&storage).expect("cleanup");
        cleanup_all(&storage).expect("cleanup again");
        let entries = list(&storage, "page-1").expect("list");
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].version_id.len(), 31);
    }

    #[test]
    fn creates_reads_and_restores_a_version() {
        let (_temp, storage) = workspace();
        let rel = page(&storage);
        save_page(&storage, &rel, "第一版").expect("save first");
        let content = read_page(&storage, &rel).expect("read first");
        let snapshot = list(&storage, &content.meta.id)
            .expect("list")
            .first()
            .expect("snapshot")
            .clone();
        save_page(&storage, &rel, "第二版").expect("save second");
        let preview = read(&storage, &content.meta.id, &snapshot.version_id).expect("preview");
        assert_eq!(preview.body.trim(), "第一版");
        restore(&storage, &rel, &snapshot.version_id).expect("restore");
        let restored = read_page(&storage, &rel).expect("read restored");
        assert_eq!(restored.body.trim(), "第一版");
        let versions = list(&storage, &restored.meta.id).expect("list");
        assert!(versions.len() >= 2);
        assert_eq!(versions[0].word_count, 3);
    }

    #[test]
    fn restores_oldest_version_even_when_archiving_prunes_it() {
        let (_temp, storage) = workspace();
        let rel = page(&storage);
        let content = read_page(&storage, &rel).expect("read page");
        let now = Utc::now();
        let mut oldest = String::new();
        for index in 0..50 {
            let entry = maybe_snapshot(
                &storage,
                &content.meta.id,
                &format!("version {index}"),
                now + Duration::minutes(index * 6),
                true,
            )
            .expect("snapshot")
            .expect("entry");
            if index == 0 {
                oldest = entry.version_id;
            }
        }
        restore(&storage, &rel, &oldest).expect("restore oldest");
        let restored = read_page(&storage, &rel).expect("read restored");
        assert_eq!(restored.body.trim(), "version 0");
    }
}
