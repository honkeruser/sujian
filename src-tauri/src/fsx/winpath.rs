use std::path::{Path, PathBuf};

use crate::storage::error::StorageError;

const MAX_NAME_CHARS: usize = 80;

const RESERVED_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$", "COM1", "COM2", "COM3", "COM4", "COM5",
    "COM6", "COM7", "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8",
    "LPT9", "COM¹", "COM²", "COM³", "LPT¹", "LPT²", "LPT³",
];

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

/// Splits a workspace-relative POSIX path into validated segments.
///
/// Absolute paths, drive prefixes, empty or dot segments and NUL bytes are
/// rejected so that every downstream file operation stays inside the workspace.
pub fn rel_segments(rel: &str) -> Result<Vec<String>, StorageError> {
    if rel.trim().is_empty() || rel.contains('\0') {
        return Err(StorageError::invalid_path(rel));
    }
    if rel.starts_with('/') || rel.starts_with('\\') {
        return Err(StorageError::invalid_path(rel));
    }
    let bytes = rel.as_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' {
        return Err(StorageError::invalid_path(rel));
    }

    let mut segments = Vec::new();
    for segment in rel.split(['/', '\\']) {
        if segment.is_empty() || segment == "." || segment == ".." {
            return Err(StorageError::invalid_path(rel));
        }
        segments.push(segment.to_string());
    }
    Ok(segments)
}

pub fn join_rel(root: &Path, rel: &str) -> Result<PathBuf, StorageError> {
    let mut path = root.to_path_buf();
    for segment in rel_segments(rel)? {
        path.push(segment);
    }
    Ok(path)
}

pub fn rel_string(root: &Path, path: &Path) -> Result<String, StorageError> {
    let relative = path
        .strip_prefix(root)
        .map_err(|_| StorageError::invalid_path(display_path(path)))?;
    let mut parts = Vec::new();
    for component in relative.components() {
        match component.as_os_str().to_str() {
            Some(part) => parts.push(part.to_string()),
            None => return Err(StorageError::invalid_path(display_path(path))),
        }
    }
    if parts.is_empty() {
        return Err(StorageError::invalid_path(display_path(path)));
    }
    Ok(parts.join("/"))
}

pub fn parent_rel(rel: &str) -> Option<String> {
    rel.rsplit_once('/').map(|(parent, _)| parent.to_string())
}

pub fn file_stem(rel: &str) -> String {
    let name = rel.rsplit('/').next().unwrap_or(rel);
    match name.rsplit_once('.') {
        Some((stem, _)) => stem.to_string(),
        None => name.to_string(),
    }
}

pub fn is_reserved_name(name: &str) -> bool {
    let base = name.split('.').next().unwrap_or(name).trim();
    let upper = base.to_uppercase();
    RESERVED_NAMES.iter().any(|reserved| *reserved == upper)
}

/// Produces a Windows-safe member name from a user-visible title.
///
/// This is the single implementation of the cleaning rules in PROJECT.md 5.5:
/// illegal characters become spaces, whitespace is collapsed, trailing dots and
/// spaces are removed and reserved device names get an underscore prefix.
pub fn sanitize_name(raw: &str) -> String {
    let mut cleaned = String::with_capacity(raw.len());
    for ch in raw.trim().chars() {
        let is_illegal = matches!(
            ch,
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' | ' '
        );
        if is_illegal || ch.is_control() || ch == '\u{3000}' {
            cleaned.push(' ');
        } else {
            cleaned.push(ch);
        }
    }

    let mut collapsed = String::with_capacity(cleaned.len());
    let mut previous_space = false;
    for ch in cleaned.chars() {
        if ch == ' ' {
            if !previous_space {
                collapsed.push(' ');
            }
            previous_space = true;
        } else {
            collapsed.push(ch);
            previous_space = false;
        }
    }

    let trimmed = collapsed
        .trim_matches(' ')
        .trim_end_matches([' ', '.'])
        .trim_start_matches('.');
    let trimmed = trimmed.trim_matches(' ');

    if trimmed.is_empty() {
        return "未命名".to_string();
    }

    let mut name = if is_reserved_name(trimmed) {
        format!("_{trimmed}")
    } else {
        trimmed.to_string()
    };

    if name.chars().count() > MAX_NAME_CHARS {
        let truncated: String = name.chars().take(MAX_NAME_CHARS).collect();
        let cleaned = truncated
            .trim_end_matches([' ', '.'])
            .trim_start_matches('.')
            .trim_matches(' ');
        name = if cleaned.is_empty() {
            "未命名".to_string()
        } else {
            cleaned.to_string()
        };
    }

    if name.eq_ignore_ascii_case(".sujian") {
        name = "_sujian".to_string();
    }

    name
}

fn member_taken(parent: &Path, candidate: &str) -> bool {
    let wanted = candidate.to_lowercase();
    let Ok(entries) = std::fs::read_dir(parent) else {
        return false;
    };
    entries
        .flatten()
        .any(|entry| entry.file_name().to_string_lossy().to_lowercase() == wanted)
}

fn suffixed(base: &str, index: u32, extension: Option<&str>) -> String {
    let stem = if index <= 1 {
        base.to_string()
    } else {
        format!("{base} ({index})")
    };
    match extension {
        Some(ext) => format!("{stem}.{ext}"),
        None => stem,
    }
}

/// Finds a free member name, appending " (2)", " (3)" ... on conflict.
pub fn unique_member_name(base: &str, extension: Option<&str>, parent: &Path) -> String {
    for index in 1..=999u32 {
        let candidate = suffixed(base, index, extension);
        if !member_taken(parent, &candidate) {
            return candidate;
        }
    }
    let token = ulid::Ulid::new().to_string();
    let suffix: String = token.chars().skip(token.chars().count() - 8).collect();
    match extension {
        Some(ext) => format!("{base}-{suffix}.{ext}"),
        None => format!("{base}-{suffix}"),
    }
}

/// Finds a free member name while allowing the current name to be reused.
pub fn unique_member_name_excluding(
    base: &str,
    extension: Option<&str>,
    parent: &Path,
    current_name: Option<&str>,
) -> String {
    let current = current_name.map(|name| name.to_lowercase());
    for index in 1..=999u32 {
        let candidate = suffixed(base, index, extension);
        let is_current = current
            .as_deref()
            .is_some_and(|name| name == candidate.to_lowercase());
        if is_current || !member_taken(parent, &candidate) {
            return candidate;
        }
    }
    unique_member_name(base, extension, parent)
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

    use super::{
        display_path, is_reserved_name, join_rel, normalize_root, parent_rel, rel_segments,
        rel_string, sanitize_name, to_extended, unique_member_name,
    };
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

    #[test]
    fn sanitizes_illegal_characters_and_whitespace() {
        assert_eq!(sanitize_name("  需求评审：初稿 "), "需求评审：初稿");
        assert_eq!(
            sanitize_name("a<b>c:d\"e/f\\g|h?i*j"),
            "a b c d e f g h i j"
        );
        assert_eq!(sanitize_name("a   b\u{3000}c"), "a b c");
        assert_eq!(sanitize_name("..."), "未命名");
        assert_eq!(sanitize_name("  .hidden"), "hidden");
        assert_eq!(sanitize_name("tail. "), "tail");
        assert_eq!(sanitize_name(""), "未命名");
    }

    #[test]
    fn prefixes_windows_reserved_names() {
        for raw in ["CON", "con", "NUL", "COM1", "LPT9", "CONIN$", "COM¹"] {
            assert!(is_reserved_name(raw), "{raw} should be reserved");
            assert_eq!(sanitize_name(raw), format!("_{}", raw));
        }
        assert_eq!(sanitize_name("CON.md"), "_CON.md");
        assert!(!is_reserved_name("console"));
    }

    #[test]
    fn truncates_long_names_to_80_characters() {
        let raw = "中".repeat(120);
        let name = sanitize_name(&raw);
        assert_eq!(name.chars().count(), 80);
    }

    #[test]
    fn adds_numeric_suffix_on_conflict() {
        let dir = tempfile::tempdir().expect("temp dir");
        std::fs::write(dir.path().join("需求评审.md"), b"x").expect("seed");
        assert_eq!(
            unique_member_name("需求评审", Some("md"), dir.path()),
            "需求评审 (2).md"
        );
        std::fs::write(dir.path().join("需求评审 (2).md"), b"x").expect("seed");
        assert_eq!(
            unique_member_name("需求评审", Some("md"), dir.path()),
            "需求评审 (3).md"
        );
    }

    #[test]
    fn treats_names_case_insensitively() {
        let dir = tempfile::tempdir().expect("temp dir");
        std::fs::write(dir.path().join("Alpha.md"), b"x").expect("seed");
        assert_eq!(
            unique_member_name("alpha", Some("md"), dir.path()),
            "alpha (2).md"
        );
    }

    #[test]
    fn rejects_paths_that_escape_the_workspace() {
        for rel in [
            "../escape.md",
            "a/../../escape.md",
            "/abs.md",
            r"C:\abs.md",
            "a//b.md",
            "./a.md",
            "",
        ] {
            assert!(
                rel_segments(rel).is_err(),
                "{rel} should be rejected as a relative path"
            );
        }
    }

    #[test]
    fn resolves_and_serializes_relative_paths() {
        let root = Path::new(r"C:\notes");
        let path = join_rel(root, "工作/项目/需求评审.md").expect("join");
        assert_eq!(display_path(&path), r"C:\notes\工作\项目\需求评审.md");
        assert_eq!(
            rel_string(root, &path).expect("rel"),
            "工作/项目/需求评审.md"
        );
        assert_eq!(
            parent_rel("工作/项目/需求评审.md").as_deref(),
            Some("工作/项目")
        );
        assert_eq!(parent_rel("a.md"), None);
    }
}
