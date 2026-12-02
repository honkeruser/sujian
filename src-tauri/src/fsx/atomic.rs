use std::io::Write;
use std::path::Path;
use std::time::{Duration, SystemTime};

use crate::storage::error::StorageError;

use super::winpath::{display_path, to_extended};

pub const TEMP_PREFIX: &str = ".sujian-tmp-";

fn temp_path(parent: &Path) -> std::path::PathBuf {
    parent.join(format!(
        "{}{}-{}",
        TEMP_PREFIX,
        std::process::id(),
        ulid::Ulid::new()
    ))
}

fn write_temp(path: &Path, bytes: &[u8]) -> std::io::Result<std::path::PathBuf> {
    let parent = path.parent().ok_or_else(|| {
        std::io::Error::new(std::io::ErrorKind::InvalidInput, "path has no parent")
    })?;
    let temp = temp_path(parent);
    let result = (|| -> std::io::Result<()> {
        let mut file = std::fs::File::create(&temp)?;
        file.write_all(bytes)?;
        file.sync_all()
    })();
    match result {
        Ok(()) => Ok(temp),
        Err(err) => {
            let _ = std::fs::remove_file(&temp);
            Err(err)
        }
    }
}

/// Writes bytes through a temporary file and atomically replaces the target.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), StorageError> {
    let temp = write_temp(path, bytes).map_err(|err| StorageError::io(Some(path), &err))?;

    if let Err(err) = replace_file(&temp, path) {
        let _ = std::fs::remove_file(&temp);
        return Err(StorageError::io(Some(path), &err));
    }

    Ok(())
}

/// Writes bytes atomically and fails when the target already exists.
///
/// Used for first-time creation so a concurrent writer can never be overwritten.
pub fn write_atomic_new(path: &Path, bytes: &[u8]) -> Result<(), StorageError> {
    let temp = write_temp(path, bytes).map_err(|err| StorageError::io(Some(path), &err))?;

    if let Err(err) = move_no_replace(&temp, path) {
        let _ = std::fs::remove_file(&temp);
        return Err(StorageError::io(Some(path), &err));
    }

    Ok(())
}

/// Moves a file without replacing an existing target.
pub fn move_no_replace(from: &Path, to: &Path) -> std::io::Result<()> {
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_WRITE_THROUGH};

        let from_wide: Vec<u16> = to_extended(from)
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let to_wide: Vec<u16> = to_extended(to)
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();

        let ok =
            unsafe { MoveFileExW(from_wide.as_ptr(), to_wide.as_ptr(), MOVEFILE_WRITE_THROUGH) };
        if ok == 0 {
            return Err(std::io::Error::last_os_error());
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        if to.exists() {
            return Err(std::io::Error::new(
                std::io::ErrorKind::AlreadyExists,
                "target already exists",
            ));
        }
        std::fs::rename(from, to)
    }
}

#[cfg(windows)]
fn replace_file(from: &Path, to: &Path) -> std::io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{
        MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
    };

    let from_wide: Vec<u16> = to_extended(from)
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let to_wide: Vec<u16> = to_extended(to)
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    let ok = unsafe {
        MoveFileExW(
            from_wide.as_ptr(),
            to_wide.as_ptr(),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
        )
    };

    if ok == 0 {
        Err(std::io::Error::last_os_error())
    } else {
        Ok(())
    }
}

#[cfg(not(windows))]
fn replace_file(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::rename(from, to)
}

/// Removes temporary files left behind by a killed process.
///
/// Files newer than max_age are kept because another writer may still own them.
pub fn cleanup_stale_temp_files(root: &Path, max_age: Duration) -> usize {
    let now = SystemTime::now();
    let mut removed = 0usize;
    for entry in walkdir::WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_map(Result::ok)
    {
        if !entry.file_type().is_file() {
            continue;
        }
        if !entry.file_name().to_string_lossy().starts_with(TEMP_PREFIX) {
            continue;
        }
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        let Ok(modified) = metadata.modified() else {
            continue;
        };
        let Ok(age) = now.duration_since(modified) else {
            continue;
        };
        if age >= max_age && std::fs::remove_file(entry.path()).is_ok() {
            removed += 1;
        }
    }
    if removed > 0 {
        eprintln!(
            "sujian: removed {removed} stale temporary file(s) under {}",
            display_path(root)
        );
    }
    removed
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, SystemTime};

    use super::{cleanup_stale_temp_files, write_atomic, write_atomic_new, TEMP_PREFIX};

    #[test]
    fn replaces_existing_file_and_leaves_no_temp_file() {
        let dir = tempfile::tempdir().expect("temp dir");
        let target = dir.path().join("state.json");

        write_atomic(&target, b"first").expect("first write");
        write_atomic(&target, b"second").expect("second write");

        let content = std::fs::read_to_string(&target).expect("read target");
        assert_eq!(content, "second");

        let leftovers: Vec<_> = std::fs::read_dir(dir.path())
            .expect("read dir")
            .filter_map(Result::ok)
            .filter(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with(".sujian-tmp-")
            })
            .collect();
        assert!(leftovers.is_empty());
    }

    #[test]
    fn create_new_keeps_the_existing_file() {
        let dir = tempfile::tempdir().expect("temp dir");
        let target = dir.path().join("未命名.md");

        write_atomic_new(&target, b"first").expect("first write");
        let error = write_atomic_new(&target, b"second").expect_err("second write must fail");
        assert_eq!(error.code, crate::storage::error::ErrorCode::NameConflict);
        assert_eq!(std::fs::read_to_string(&target).expect("read"), "first");
    }

    #[test]
    fn removes_stale_temp_files_only() {
        let dir = tempfile::tempdir().expect("temp dir");
        let nested = dir.path().join("工作").join("项目");
        std::fs::create_dir_all(&nested).expect("create nested");

        let stale = dir
            .path()
            .join("工作")
            .join("项目")
            .join(format!("{TEMP_PREFIX}crash"));
        let fresh = dir.path().join(format!("{TEMP_PREFIX}fresh"));
        std::fs::write(&stale, b"partial").expect("write stale");
        std::fs::write(&fresh, b"partial").expect("write fresh");

        let old = SystemTime::now() - Duration::from_secs(48 * 60 * 60);
        std::fs::File::options()
            .write(true)
            .open(&stale)
            .expect("open stale")
            .set_modified(old)
            .expect("set mtime");

        let removed = cleanup_stale_temp_files(dir.path(), Duration::from_secs(24 * 60 * 60));
        assert_eq!(removed, 1);
        assert!(!stale.exists());
        assert!(fresh.exists());
    }
}
