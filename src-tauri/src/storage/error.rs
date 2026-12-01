use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[allow(dead_code)]
pub enum ErrorCode {
    WorkspaceNotFound,
    WorkspaceNotWritable,
    WorkspaceVersionTooNew,
    InvalidPath,
    ReservedName,
    NameConflict,
    NotFound,
    AlreadyExists,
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
        Self::new(ErrorCode::InvalidPath, "path is not a valid absolute path").with_path(path)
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

    pub fn io(path: Option<&std::path::Path>, source: &std::io::Error) -> Self {
        Self {
            code: ErrorCode::IoError,
            message: source.to_string(),
            path: path.map(crate::fsx::winpath::display_path),
        }
    }
}
