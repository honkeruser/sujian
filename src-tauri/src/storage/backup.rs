use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};

use chrono::Local;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::fsx::winpath;
use crate::model::WorkspaceInfo;
use crate::storage::app_state::{self, AppStateInner};
use crate::storage::error::{ErrorCode, StorageError};

use super::{workspace, Storage};

const WORKSPACE_ENTRY: &str = ".sujian/workspace.json";
const MAX_ENTRIES: usize = 200_000;
const MAX_UNCOMPRESSED: u64 = 8 * 1024 * 1024 * 1024;

fn zip_error(path: &Path, message: impl Into<String>) -> StorageError {
    StorageError::new(ErrorCode::ExportFailed, message).with_path(winpath::display_path(path))
}

fn absolute_dir(raw: &str, label: &str) -> Result<PathBuf, StorageError> {
    let path = Path::new(raw.trim());
    if !path.is_absolute() {
        return Err(StorageError::invalid_path(raw));
    }
    let canonical = std::fs::canonicalize(path)
        .map_err(|err| zip_error(path, format!("{label} is not available: {err}")))?;
    if !canonical.is_dir() {
        return Err(zip_error(&canonical, format!("{label} is not a folder")));
    }
    Ok(canonical)
}

fn archive_path(raw: &str) -> Result<PathBuf, StorageError> {
    let path = Path::new(raw.trim());
    if !path.is_absolute() {
        return Err(StorageError::invalid_path(raw));
    }
    let canonical = std::fs::canonicalize(path)
        .map_err(|err| zip_error(path, format!("backup file is not available: {err}")))?;
    if !canonical.is_file() {
        return Err(zip_error(&canonical, "backup path is not a file"));
    }
    Ok(canonical)
}

fn is_index_file(name: &str) -> bool {
    matches!(name, "index.db" | "index.db-wal" | "index.db-shm")
}

fn is_temp_file(name: &str) -> bool {
    name.starts_with(crate::fsx::atomic::TEMP_PREFIX)
}

fn relative_entry(root: &Path, path: &Path, is_dir: bool) -> Option<String> {
    let relative = path.strip_prefix(root).ok()?;
    let mut parts = Vec::new();
    for component in relative.components() {
        parts.push(component.as_os_str().to_str()?.to_string());
    }
    if parts.is_empty() {
        return None;
    }
    let mut name = parts.join("/");
    if is_dir {
        name.push('/');
    }
    Some(name)
}

/// Writes a complete workspace zip, excluding the rebuildable search index.
pub fn export_workspace(storage: &Storage, dest_dir: &str) -> Result<String, StorageError> {
    let destination = absolute_dir(dest_dir, "backup folder")?;
    let root = std::fs::canonicalize(storage.root())
        .map_err(|err| StorageError::io(Some(storage.root()), &err))?;
    if destination.starts_with(&root) {
        return Err(zip_error(
            &destination,
            "backup folder must be outside the workspace",
        ));
    }
    let _write = storage.write_guard();

    let folder = root
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("工作区");
    let base = format!(
        "{}-备份-{}",
        winpath::sanitize_name(folder),
        Local::now().format("%Y%m%d-%H%M")
    );
    let file_name = winpath::unique_member_name(&base, Some("zip"), &destination);
    let target = destination.join(&file_name);

    let file = File::create(&target).map_err(|err| StorageError::io(Some(&target), &err))?;
    let mut writer = ZipWriter::new(file);
    let options = SimpleFileOptions::default()
        .compression_method(CompressionMethod::Deflated)
        .unix_permissions(0o644);
    let dir_options = SimpleFileOptions::default()
        .compression_method(CompressionMethod::Stored)
        .unix_permissions(0o755);

    let walker = walkdir::WalkDir::new(&root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|entry| {
            let name = entry.file_name().to_string_lossy();
            !is_temp_file(&name)
        });

    for entry in walker {
        let entry = entry.map_err(|err| {
            zip_error(
                &root,
                format!("backup could not read the workspace: {err}"),
            )
        })?;
        let path = entry.path();
        if path == root.as_path() {
            continue;
        }
        if entry.path_is_symlink() {
            continue;
        }
        let is_dir = entry.file_type().is_dir();
        let name = entry.file_name().to_string_lossy();
        if !is_dir && is_index_file(&name) {
            continue;
        }
        let Some(entry_name) = relative_entry(&root, path, is_dir) else {
            continue;
        };
        if is_dir {
            writer
                .add_directory(entry_name, dir_options)
                .map_err(|err| zip_error(path, format!("backup failed: {err}")))?;
            continue;
        }
        writer
            .start_file(entry_name, options)
            .map_err(|err| zip_error(path, format!("backup failed: {err}")))?;
        let mut source =
            File::open(path).map_err(|err| StorageError::io(Some(path), &err))?;
        std::io::copy(&mut source, &mut writer)
            .map_err(|err| zip_error(path, format!("backup failed: {err}")))?;
    }

    writer
        .finish()
        .map_err(|err| zip_error(&target, format!("backup failed: {err}")))?;
    Ok(winpath::display_path(&target))
}

fn validate_archive(archive: &mut ZipArchive<File>, path: &Path) -> Result<(), StorageError> {
    if archive.len() > MAX_ENTRIES {
        return Err(zip_error(path, "backup contains too many files"));
    }
    let mut has_workspace = false;
    let mut total: u64 = 0;
    for index in 0..archive.len() {
        let entry = archive
            .by_index(index)
            .map_err(|err| zip_error(path, format!("backup is invalid: {err}")))?;
        let Some(name) = entry.enclosed_name() else {
            return Err(zip_error(path, "backup contains an unsafe path"));
        };
        let normalized = name.to_string_lossy().replace('\\', "/");
        if normalized == WORKSPACE_ENTRY {
            has_workspace = true;
        }
        if let Some(mode) = entry.unix_mode() {
            if mode & 0o170000 == 0o120000 {
                return Err(zip_error(path, "backup contains a symbolic link"));
            }
        }
        total = total.saturating_add(entry.size());
        if total > MAX_UNCOMPRESSED {
            return Err(zip_error(path, "backup is too large to restore"));
        }
    }
    if !has_workspace {
        return Err(zip_error(
            path,
            "backup does not contain .sujian/workspace.json",
        ));
    }
    Ok(())
}

fn destination_is_safe(destination: &Path) -> Result<(), StorageError> {
    let mut entries = std::fs::read_dir(destination)
        .map_err(|err| StorageError::io(Some(destination), &err))?;
    if entries.next().is_none() {
        return Ok(());
    }
    let marker = destination.join(".sujian").join("workspace.json");
    if marker.is_file() {
        return Ok(());
    }
    Err(zip_error(
        destination,
        "restore target must be empty or an existing Sujian workspace",
    ))
}

fn remove_index_files(meta: &Path) {
    for name in ["index.db", "index.db-wal", "index.db-shm"] {
        let _ = std::fs::remove_file(meta.join(name));
    }
}

/// Extracts a backup into an empty (or existing workspace) folder, then opens
/// that folder so the UI can switch to it.
pub fn restore_workspace(
    inner: &AppStateInner,
    zip_path: &str,
    destination: &str,
) -> Result<WorkspaceInfo, StorageError> {
    let archive_path = archive_path(zip_path)?;
    let destination = absolute_dir(destination, "restore folder")?;
    if let Ok(current) = app_state::current(inner) {
        if let Ok(current_root) = std::fs::canonicalize(current.root()) {
            if destination.starts_with(&current_root) {
                return Err(zip_error(
                    &destination,
                    "restore folder must be outside the open workspace",
                ));
            }
        }
    }
    destination_is_safe(&destination)?;

    let file = File::open(&archive_path)
        .map_err(|err| StorageError::io(Some(&archive_path), &err))?;
    let mut archive = ZipArchive::new(file)
        .map_err(|err| zip_error(&archive_path, format!("backup is invalid: {err}")))?;
    validate_archive(&mut archive, &archive_path)?;

    for index in 0..archive.len() {
        let mut entry = archive
            .by_index(index)
            .map_err(|err| zip_error(&archive_path, format!("backup is invalid: {err}")))?;
        let Some(name) = entry.enclosed_name() else {
            return Err(zip_error(&archive_path, "backup contains an unsafe path"));
        };
        let normalized = name.to_string_lossy().replace('\\', "/");
        let leaf = normalized.rsplit('/').next().unwrap_or("");
        if !entry.is_dir() && is_index_file(leaf) {
            continue;
        }
        let target = destination.join(&name);
        if entry.is_dir() {
            std::fs::create_dir_all(&target)
                .map_err(|err| StorageError::io(Some(&target), &err))?;
            continue;
        }
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|err| StorageError::io(Some(parent), &err))?;
        }
        let mut output = File::create(&target).map_err(|err| StorageError::io(Some(&target), &err))?;
        std::io::copy(&mut entry, &mut output)
            .map_err(|err| StorageError::io(Some(&target), &err))?;
        output
            .flush()
            .map_err(|err| StorageError::io(Some(&target), &err))?;
    }

    remove_index_files(&destination.join(".sujian"));
    let info = workspace::open(inner, &winpath::display_path(&destination))?;
    let logs = crate::logging::ensure_workspace_log_dir(&destination);
    if let Err(err) = logs {
        log::warn!("failed to prepare workspace logs: {err}");
    }
    Ok(info)
}

#[cfg(test)]
mod tests {
    use std::io::Write;
    use std::sync::Arc;

    use tempfile::TempDir;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    use super::{export_workspace, restore_workspace};
    use crate::storage::app_state::AppState;
    use crate::storage::fs_repo::{create_notebook, create_page, create_section, save_page};
    use crate::storage::Storage;

    fn workspace() -> (TempDir, Arc<Storage>, Arc<crate::storage::app_state::AppStateInner>) {
        let temp = TempDir::new().expect("temp dir");
        let root = temp.path().join("我的笔记");
        std::fs::create_dir_all(&root).expect("root");
        let inner = AppState::init(temp.path().join("config"))
            .expect("state")
            .shared();
        crate::storage::workspace::open(&inner, root.to_str().expect("utf8")).expect("open");
        let storage = Arc::new(Storage::open(root).expect("storage"));
        (temp, storage, inner)
    }

    #[test]
    fn backup_roundtrip_restores_pages_without_index() {
        let (temp, storage, inner) = workspace();
        let notebook = create_notebook(&storage, "工作").expect("notebook");
        let section = create_section(&storage, &notebook.rel_path, "项目").expect("section");
        let page = create_page(&storage, &section.rel_path, Some("备份页")).expect("page");
        save_page(&storage, &page.rel_path, "正文\n").expect("save");

        let out = temp.path().join("备份");
        std::fs::create_dir(&out).expect("out");
        let zip = export_workspace(&storage, out.to_str().expect("utf8")).expect("backup");
        assert!(std::path::Path::new(&zip).is_file());

        let restored = temp.path().join("恢复");
        std::fs::create_dir(&restored).expect("restore dir");
        let info = restore_workspace(&inner, &zip, restored.to_str().expect("utf8"))
            .expect("restore");
        assert_eq!(info.name, "我的笔记");
        assert!(restored.join(".sujian/workspace.json").is_file());
        assert!(restored.join("工作/项目/备份页.md").is_file());
        assert!(restored.join(".sujian/index.db").is_file());
    }

    #[test]
    fn restore_rejects_a_non_workspace_folder() {
        let (temp, storage, inner) = workspace();
        let out = temp.path().join("备份");
        std::fs::create_dir(&out).expect("out");
        let zip = export_workspace(&storage, out.to_str().expect("utf8")).expect("backup");
        let target = temp.path().join("已有文件");
        std::fs::create_dir(&target).expect("target");
        std::fs::write(target.join("保留.txt"), b"keep").expect("seed");
        let error = restore_workspace(&inner, &zip, target.to_str().expect("utf8"))
            .expect_err("must reject");
        assert_eq!(error.code, crate::storage::error::ErrorCode::ExportFailed);
        assert!(target.join("保留.txt").is_file());
    }

    #[test]
    fn restore_rejects_path_traversal_entries() {
        let (temp, _storage, inner) = workspace();
        let zip_path = temp.path().join("bad.zip");
        let file = std::fs::File::create(&zip_path).expect("zip");
        let mut writer = ZipWriter::new(file);
        writer
            .start_file("../evil.txt", SimpleFileOptions::default())
            .expect("entry");
        writer.write_all(b"bad").expect("write");
        writer.finish().expect("finish");

        let target = temp.path().join("target");
        std::fs::create_dir(&target).expect("target");
        let error = restore_workspace(&inner, zip_path.to_str().expect("utf8"), target.to_str().expect("utf8"))
            .expect_err("must reject");
        assert_eq!(error.code, crate::storage::error::ErrorCode::ExportFailed);
    }
}
