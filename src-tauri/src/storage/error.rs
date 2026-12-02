use serde::Serialize;

/// Error codes returned to the frontend.
///
/// The storage facade uses the four core codes (NOT_FOUND, PERMISSION, IO,
/// CONFLICT) for page and tree operations. The finer workspace bootstrap codes
/// are kept so the welcome screen can explain why a folder cannot be opened.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[allow(dead_code)]
pub enum ErrorCode {
    WorkspaceNotFound,
    WorkspaceNotWritable,
    WorkspaceVersionTooNew,
    InvalidPath,
    ReservedName,
    #[serde(rename = "CONFLICT")]
    NameConflict,
    Permission,
    NotFound,
    AlreadyExists,
    #[serde(rename = "IO")]
    IoError,
    DbError,
    ParseError,
    InvalidFrontmatter,
    AssetNotFound,
    AssetTooLarge,
    UnsupportedFormat,
    ConflictExternalChange,
    TrashEntryMissing,
    ExportFailed,
    Internal,
}

#[derive(Debug, Clone, Serialize, thiserror::Error)]
#[serde(rename_all = "camelCase")]
#[error("{message}")]
pub struct StorageError {
    pub code: ErrorCode,
    pub message: String,
    pub path: Option<String>,
}

#[allow(dead_code)]
impl StorageError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            path: None,
        }
    }

    pub fn with_path(mut self, path: impl Into<String>) -> Self {
        self.path = Some(path.into());
        self
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::Internal, message)
    }

    pub fn invalid_path(path: impl Into<String>) -> Self {
        let path = path.into();
        Self::new(
            ErrorCode::InvalidPath,
            "path is not a valid workspace-relative path",
        )
        .with_path(path)
    }

    pub fn workspace_not_found(path: impl Into<String>) -> Self {
        let path = path.into();
        Self::new(
            ErrorCode::WorkspaceNotFound,
            "workspace folder does not exist",
        )
        .with_path(path)
    }

    pub fn workspace_not_writable(path: impl Into<String>, detail: &str) -> Self {
        let path = path.into();
        Self::new(
            ErrorCode::WorkspaceNotWritable,
            format!("workspace folder is not writable: {detail}"),
        )
        .with_path(path)
    }

    pub fn not_found(path: impl Into<String>, message: impl Into<String>) -> Self {
        let path = path.into();
        Self::new(ErrorCode::NotFound, message).with_path(path)
    }

    pub fn already_exists(path: impl Into<String>) -> Self {
        let path = path.into();
        Self::new(
            ErrorCode::AlreadyExists,
            "folder is already a Sujian workspace",
        )
        .with_path(path)
    }

    pub fn permission(path: impl Into<String>, message: impl Into<String>) -> Self {
        let path = path.into();
        Self::new(ErrorCode::Permission, message).with_path(path)
    }

    pub fn conflict(path: impl Into<String>, message: impl Into<String>) -> Self {
        let path = path.into();
        Self::new(ErrorCode::NameConflict, message).with_path(path)
    }

    pub fn reserved_name(path: impl Into<String>) -> Self {
        let path = path.into();
        Self::new(ErrorCode::ReservedName, "name is reserved on Windows").with_path(path)
    }

    pub fn db(path: impl Into<String>, message: impl Into<String>) -> Self {
        let path = path.into();
        Self::new(ErrorCode::DbError, message).with_path(path)
    }

    pub fn version_too_new(path: impl Into<String>, version: u32) -> Self {
        let path = path.into();
        Self::new(
            ErrorCode::WorkspaceVersionTooNew,
            format!("workspace schema version {version} is newer than supported version"),
        )
        .with_path(path)
    }

    pub fn parse_error(path: impl Into<String>, message: impl Into<String>) -> Self {
        let path = path.into();
        Self::new(ErrorCode::ParseError, message).with_path(path)
    }

    pub fn asset_not_found(path: impl Into<String>) -> Self {
        let path = path.into();
        Self::new(ErrorCode::AssetNotFound, "referenced asset does not exist").with_path(path)
    }

    pub fn asset_too_large(path: impl Into<String>, limit: usize) -> Self {
        let path = path.into();
        Self::new(
            ErrorCode::AssetTooLarge,
            format!("asset exceeds the {limit} byte limit"),
        )
        .with_path(path)
    }

    pub fn unsupported_format(path: impl Into<String>, message: impl Into<String>) -> Self {
        let path = path.into();
        Self::new(ErrorCode::UnsupportedFormat, message).with_path(path)
    }

    fn code_for_io(err: &std::io::Error) -> ErrorCode {
        match err.kind() {
            std::io::ErrorKind::PermissionDenied => ErrorCode::Permission,
            std::io::ErrorKind::AlreadyExists => ErrorCode::NameConflict,
            std::io::ErrorKind::NotFound => ErrorCode::NotFound,
            _ => ErrorCode::IoError,
        }
    }

    pub fn io(path: Option<&std::path::Path>, source: &std::io::Error) -> Self {
        Self {
            code: Self::code_for_io(source),
            message: source.to_string(),
            path: path.map(crate::fsx::winpath::display_path),
        }
    }

    /// Variant for paths that must stay workspace-relative in the payload.
    pub fn io_rel(path: &str, source: &std::io::Error) -> Self {
        Self {
            code: Self::code_for_io(source),
            message: source.to_string(),
            path: Some(path.to_string()),
        }
    }
}
