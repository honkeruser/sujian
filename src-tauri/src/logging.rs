use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use chrono::Local;
use tauri::AppHandle;
use tauri_plugin_log::{
    attach_logger, RotationStrategy, Target, TargetKind, TimezoneStrategy,
};

use crate::storage::app_state::{self, AppStateInner};

const LOG_RETENTION: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const CLEANUP_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);

pub fn workspace_log_dir(root: &Path) -> PathBuf {
    root.join(".sujian").join("logs")
}

pub fn ensure_workspace_log_dir(root: &Path) -> Result<PathBuf, std::io::Error> {
    let dir = workspace_log_dir(root);
    std::fs::create_dir_all(&dir)?;
    cleanup_workspace_logs(root);
    Ok(dir)
}

/// Daily files are kept for seven days; this bounds the log folder without
/// relying on the plugin's size-based rotation.
pub fn cleanup_workspace_logs(root: &Path) {
    let dir = workspace_log_dir(root);
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return;
    };
    let cutoff = SystemTime::now().checked_sub(LOG_RETENTION);
    let Some(cutoff) = cutoff else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if !name.starts_with("sujian-") || !name.ends_with(".log") {
            continue;
        }
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        if metadata.modified().is_ok_and(|modified| modified < cutoff) {
            let _ = std::fs::remove_file(path);
        }
    }
}

struct WorkspaceLogger {
    inner: Box<dyn log::Log>,
    state: Arc<AppStateInner>,
    last_cleanup: Mutex<Option<Instant>>,
}

impl WorkspaceLogger {
    fn should_cleanup(&self) -> bool {
        let Ok(mut slot) = self.last_cleanup.lock() else {
            return false;
        };
        let now = Instant::now();
        match *slot {
            Some(last) if now.duration_since(last) < CLEANUP_INTERVAL => false,
            _ => {
                *slot = Some(now);
                true
            }
        }
    }

    fn write_workspace_record(&self, record: &log::Record<'_>) {
        let Ok(storage) = app_state::current(&self.state) else {
            return;
        };
        let root = storage.root();
        let dir = workspace_log_dir(root);
        if std::fs::create_dir_all(&dir).is_err() {
            return;
        }
        if self.should_cleanup() {
            cleanup_workspace_logs(root);
        }
        let now = Local::now();
        let path = dir.join(format!("sujian-{}.log", now.format("%Y-%m-%d")));
        let line = format!(
            "{} [{:<5}] {}: {}\n",
            now.format("%Y-%m-%d %H:%M:%S"),
            record.level().as_str(),
            record.target(),
            record.args()
        );
        if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
            let _ = file.write_all(line.as_bytes());
        }
    }
}

impl log::Log for WorkspaceLogger {
    fn enabled(&self, metadata: &log::Metadata<'_>) -> bool {
        self.inner.enabled(metadata)
    }

    fn log(&self, record: &log::Record<'_>) {
        self.inner.log(record);
        if record.level() <= log::Level::Info {
            self.write_workspace_record(record);
        }
    }

    fn flush(&self) {
        self.inner.flush();
    }
}

/// Configures tauri-plugin-log for the app-level log and adds a workspace
/// target that follows the currently open folder.
pub fn init(app: &AppHandle, state: Arc<AppStateInner>) -> Result<(), Box<dyn std::error::Error>> {
    let mut builder = tauri_plugin_log::Builder::new()
        .clear_targets()
        .timezone_strategy(TimezoneStrategy::UseLocal)
        .rotation_strategy(RotationStrategy::KeepOne)
        .max_file_size(2 * 1024 * 1024)
        .level(log::LevelFilter::Info)
        .target(Target::new(TargetKind::LogDir {
            file_name: Some("sujian".to_string()),
        }));
    if cfg!(debug_assertions) {
        builder = builder.target(Target::new(TargetKind::Stdout));
    }
    let (plugin, max_level, inner) = builder.split(app)?;
    app.plugin(plugin)?;
    attach_logger(
        max_level,
        Box::new(WorkspaceLogger {
            inner,
            state,
            last_cleanup: Mutex::new(None),
        }),
    )?;
    Ok(())
}
