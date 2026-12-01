use std::path::{Path, PathBuf};

use crate::storage::error::StorageError;

pub fn display_path(path: &Path) -> String {
    let text = path.to_string_lossy();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else if let Some(rest) = text.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        text.into_owned()
    }
}

pub fn to_extended(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    if text.starts_with(r"\\?\") {
        return path.to_path_buf();
    }
    if let Some(rest) = text.strip_prefix(r"\\") {
        return PathBuf::from(format!(r"\\?\UNC\{rest}"));
    }
    if text.len() >= 2 && text.as_bytes()[1] == b':' {
        return PathBuf::from(format!(r"\\?\{text}"));
    }
    path.to_path_buf()
}

pub fn normalize_root(raw: &str) -> Result<PathBuf, StorageError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(StorageError::invalid_path(raw));
    }
    let path = Path::new(trimmed);
    if !path.is_absolute() {
        return Err(StorageError::invalid_path(raw));
    }
    if display_path(path).chars().count() > 200 {
        return Err(StorageError::invalid_path(display_path(path)));
    }
    let canonical = std::fs::canonicalize(path).map_err(|err| {
        if err.kind() == std::io::ErrorKind::NotFound {
            StorageError::workspace_not_found(display_path(path))
        } else {
            StorageError::io(Some(path), &err)
        }
    })?;
    if !canonical.is_dir() {
        return Err(StorageError::workspace_not_found(display_path(&canonical)));
    }
    Ok(canonical)
}

pub fn assert_writable(dir: &Path) -> Result<(), StorageError> {
    let display = display_path(dir);
    let probe = dir.join(format!(".sujian-write-{}", ulid::Ulid::new()));
    match std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&probe)
    {
        Ok(file) => {
            drop(file);
            let _ = std::fs::remove_file(&probe);
            Ok(())
        }
        Err(err) => Err(StorageError::workspace_not_writable(
            display,
            &err.to_string(),
        )),
    }
}

#[cfg(windows)]
pub fn hide_directory(dir: &Path) {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{
        GetFileAttributesW, SetFileAttributesW, FILE_ATTRIBUTE_HIDDEN,
    };

    let wide: Vec<u16> = to_extended(dir)
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let attributes = unsafe { GetFileAttributesW(wide.as_ptr()) };
    if attributes == u32::MAX {
        return;
    }
    let _ = unsafe { SetFileAttributesW(wide.as_ptr(), attributes | FILE_ATTRIBUTE_HIDDEN) };
}

#[cfg(not(windows))]
pub fn hide_directory(_dir: &Path) {}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::{display_path, normalize_root, to_extended};
    use crate::storage::error::ErrorCode;

    #[test]
    fn strips_extended_prefix_for_display() {
        assert_eq!(
            display_path(Path::new(r"\\?\C:\notes\a.md")),
            r"C:\notes\a.md"
        );
        assert_eq!(
            display_path(Path::new(r"\\?\UNC\server\share\notes")),
            r"\\server\share\notes"
        );
        assert_eq!(display_path(Path::new(r"C:\notes")), r"C:\notes");
    }

    #[test]
    fn wraps_drive_and_unc_paths() {
        assert_eq!(
            to_extended(Path::new(r"C:\notes"))
                .to_string_lossy()
                .to_string(),
            r"\\?\C:\notes"
        );
        assert_eq!(
            to_extended(Path::new(r"\\server\share\notes"))
                .to_string_lossy()
                .to_string(),
            r"\\?\UNC\server\share\notes"
        );
    }

    #[test]
    fn rejects_workspace_roots_longer_than_200_characters() {
        let long_root = format!("C:\\{}", "a".repeat(210));
        let error = normalize_root(&long_root).expect_err("long root");
        assert_eq!(error.code, ErrorCode::InvalidPath);
    }
}
