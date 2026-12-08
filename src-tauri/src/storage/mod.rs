pub mod app_state;
pub mod assets;
pub mod backup;
pub mod error;
pub mod export;
pub mod frontmatter;
pub mod fs_repo;
pub mod history;
pub mod index;
pub mod pdf;
pub mod trash;
pub mod workspace;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use crate::fsx::{atomic, winpath};
use crate::model::{IndexStatusView, PageMeta, SearchHit, SearchResult};

use error::StorageError;
use index::{Index, PageRecord, SearchFilters, INDEX_REL_PATH};

const META_DIR: &str = ".sujian";
const STALE_TEMP_AGE: Duration = Duration::from_secs(24 * 60 * 60);
const EXCERPT_CHARS: usize = 200;

/// Workspace-scoped storage facade.
///
/// All mutations are serialized by one write lock, so concurrent saves of the
/// same page cannot interleave their read-modify-write cycles. Reads only take
/// the index mutex and stay concurrent.
pub struct Storage {
    root: PathBuf,
    write_lock: Mutex<()>,
    index: Mutex<Option<Index>>,
    status: Mutex<IndexStatusView>,
    rebuild_active: AtomicBool,
    rebuild_scheduled: AtomicBool,
}
impl Storage {
    pub fn open(root: PathBuf) -> Result<Self, StorageError> {
        let meta = root.join(META_DIR);
        if !meta.is_dir() {
            return Err(StorageError::not_found(
                winpath::display_path(&root),
                "workspace is not initialized",
            ));
        }
        atomic::cleanup_stale_temp_files(&root, STALE_TEMP_AGE);

        let storage = Self {
            root,
            write_lock: Mutex::new(()),
            index: Mutex::new(None),
            status: Mutex::new(IndexStatusView {
                state: "rebuilding".to_string(),
                done: 0,
                total: 0,
                page_count: 0,
                message: Some("search index is being prepared".to_string()),
            }),
            rebuild_active: AtomicBool::new(false),
            rebuild_scheduled: AtomicBool::new(false),
        };
        storage.init_index();
        if let Err(err) = history::cleanup_all(&storage) {
            eprintln!("sujian: failed to clean up history snapshots: {err}");
        }
        if let Err(err) = trash::cleanup_expired(&storage, trash::TRASH_RETENTION_DAYS) {
            eprintln!("sujian: failed to clean up expired trash entries: {err}");
        }
        Ok(storage)
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Recovers poisoned locks instead of failing the whole storage layer.
    pub(crate) fn write_guard(&self) -> MutexGuard<'_, ()> {
        self.write_lock
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub(crate) fn index_guard(&self) -> MutexGuard<'_, Option<Index>> {
        self.index
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn status_guard(&self) -> MutexGuard<'_, IndexStatusView> {
        self.status
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub(crate) fn resolve(&self, rel: &str) -> Result<PathBuf, StorageError> {
        winpath::join_rel(&self.root, rel)
    }

    pub(crate) fn to_rel(&self, path: &Path) -> Result<String, StorageError> {
        winpath::rel_string(&self.root, path)
    }

    fn index_path(&self) -> PathBuf {
        self.root.join(META_DIR).join("index.db")
    }

    fn quarantine_index(&self, db_path: &Path) {
        let bad = db_path.with_file_name(format!("index.db.bad-{}", ulid::Ulid::new()));
        if std::fs::rename(db_path, &bad).is_err() {
            let _ = std::fs::remove_file(db_path);
        }
        let _ = std::fs::remove_file(db_path.with_extension("db-wal"));
        let _ = std::fs::remove_file(db_path.with_extension("db-shm"));
    }

    fn remove_index_files(&self, db_path: &Path) {
        let _ = std::fs::remove_file(db_path);
        let _ = std::fs::remove_file(db_path.with_extension("db-wal"));
        let _ = std::fs::remove_file(db_path.with_extension("db-shm"));
    }

    fn set_status(&self, status: IndexStatusView) {
        *self.status_guard() = status;
    }

    pub fn status_view(&self) -> IndexStatusView {
        self.status_guard().clone()
    }

    pub fn needs_rebuild(&self) -> bool {
        self.status_view().state != "ready"
    }

    fn init_index(&self) {
        if let Err(err) = self.try_init_index() {
            eprintln!("sujian: failed to initialize search index: {err}");
            self.set_status(IndexStatusView {
                state: "unavailable".to_string(),
                done: 0,
                total: 0,
                page_count: 0,
                message: Some(err.to_string()),
            });
        }
    }

    fn create_empty_index(&self, db_path: &Path) -> Result<(), StorageError> {
        let index = Index::create(db_path)?;
        drop(index);
        self.set_status(IndexStatusView {
            state: "rebuilding".to_string(),
            done: 0,
            total: 0,
            page_count: 0,
            message: Some("search index is waiting for its first rebuild".to_string()),
        });
        Ok(())
    }

    fn try_init_index(&self) -> Result<(), StorageError> {
        let db_path = self.index_path();
        if !db_path.exists() {
            return self.create_empty_index(&db_path);
        }
        match Index::open_compatible(&db_path) {
            Ok(Some(index)) => match index.page_count() {
                Ok(0) if index::count_markdown(&self.root) > 0 => {
                    eprintln!("sujian: search index is empty but pages exist, rebuilding");
                    drop(index);
                    self.remove_index_files(&db_path);
                    self.create_empty_index(&db_path)
                }
                Ok(count) => {
                    *self.index_guard() = Some(index);
                    self.set_status(IndexStatusView {
                        state: "ready".to_string(),
                        done: count,
                        total: count,
                        page_count: count,
                        message: None,
                    });
                    Ok(())
                }
                Err(err) => {
                    eprintln!("sujian: search index cannot be counted, recreating: {err}");
                    drop(index);
                    self.quarantine_index(&db_path);
                    self.create_empty_index(&db_path)
                }
            },
            Ok(None) => {
                eprintln!("sujian: search index schema is stale, rebuilding");
                self.remove_index_files(&db_path);
                self.create_empty_index(&db_path)
            }
            Err(err) => {
                eprintln!("sujian: search index is unusable, recreating: {err}");
                self.quarantine_index(&db_path);
                self.create_empty_index(&db_path)
            }
        }
    }

    fn with_index<T>(
        &self,
        action: impl FnOnce(&mut Index) -> Result<T, StorageError>,
    ) -> Result<T, StorageError> {
        let mut guard = self.index_guard();
        match guard.as_mut() {
            Some(index) => action(index),
            None => Err(StorageError::db(
                INDEX_REL_PATH,
                "search index is unavailable",
            )),
        }
    }

    pub(crate) fn index_page(&self, meta: &PageMeta, body: &str) -> Result<(), StorageError> {
        let text = frontmatter::plain_text(body);
        let section_rel_path = if meta.section.trim().is_empty() {
            meta.notebook.clone()
        } else {
            format!("{}/{}", meta.notebook, meta.section)
        };
        let record = PageRecord {
            id: meta.id.clone(),
            rel_path: meta.rel_path.clone(),
            title: meta.title.clone(),
            notebook_rel_path: meta.notebook.clone(),
            section_rel_path,
            created: meta.created.clone(),
            updated: meta.updated.clone(),
            excerpt: text.chars().take(EXCERPT_CHARS).collect(),
            body_text: text,
            tags: meta.tags.clone(),
        };
        self.with_index(|index| index.upsert(&record))
    }

    pub(crate) fn index_remove_page(&self, page_id: &str) -> Result<(), StorageError> {
        self.with_index(|index| index.remove_page(page_id))
    }

    pub(crate) fn index_remove_under(&self, rel_prefix: &str) -> Result<(), StorageError> {
        self.with_index(|index| index.remove_under(rel_prefix))
    }

    /// Re-indexes every Markdown file under a renamed or moved directory.
    pub(crate) fn reindex_subtree(&self, rel_dir: &str) -> Result<(), StorageError> {
        let dir = self.resolve(rel_dir)?;
        let mut records = Vec::new();
        for entry in walkdir::WalkDir::new(&dir)
            .follow_links(false)
            .into_iter()
            .filter_map(Result::ok)
        {
            if !entry.file_type().is_file() {
                continue;
            }
            let is_markdown = entry
                .path()
                .extension()
                .and_then(|ext| ext.to_str())
                .is_some_and(|ext| ext.eq_ignore_ascii_case("md"));
            if !is_markdown {
                continue;
            }
            let Ok(rel_path) = self.to_rel(entry.path()) else {
                continue;
            };
            let Ok(text) = std::fs::read_to_string(entry.path()) else {
                continue;
            };
            records.push(index::record_from_text(&rel_path, &text));
        }
        self.with_index(|index| {
            for record in &records {
                index.upsert(record)?;
            }
            Ok(())
        })
    }

    pub fn index_status(&self) -> IndexStatusView {
        self.status_view()
    }

    pub fn index_tags(&self) -> Result<Vec<String>, StorageError> {
        if self.status_view().state != "ready" {
            return Ok(Vec::new());
        }
        self.with_index(|index| index.tags())
    }

    #[cfg(test)]
    pub fn search(&self, query: &str, limit: u32, offset: u32) -> Result<SearchResult, StorageError> {
        self.search_with_filters(query, &SearchFilters::default(), limit, offset)
    }

    pub fn search_with_filters(
        &self,
        query: &str,
        filters: &SearchFilters,
        limit: u32,
        offset: u32,
    ) -> Result<SearchResult, StorageError> {
        let status = self.status_view();
        if status.state != "ready" {
            let message = if status.state == "rebuilding" {
                "search index is rebuilding"
            } else {
                "search index is unavailable"
            };
            return Err(StorageError::db(INDEX_REL_PATH, message));
        }

        let limit = limit.clamp(1, 200);
        let page = self.with_index(|index| index.search(query, filters, limit, offset))?;
        let hits = page
            .hits
            .into_iter()
            .map(|record| SearchHit {
                id: record.id,
                rel_path: record.rel_path,
                title: record.title,
                excerpt: record.excerpt,
                updated: record.updated,
                score: record.score,
                notebook_rel_path: record.notebook_rel_path,
                section_rel_path: record.section_rel_path,
                title_hit: record.title_hit,
            })
            .collect();
        Ok(SearchResult {
            hits,
            total: page.total,
            mode: page.mode.to_string(),
        })
    }

    #[cfg(test)]
    pub fn rebuild_index(&self) -> Result<u32, StorageError> {
        self.rebuild_index_with_progress(|_| {})
    }

    pub fn rebuild_index_with_progress<F>(&self, mut report: F) -> Result<u32, StorageError>
    where
        F: FnMut(&IndexStatusView),
    {
        if self.rebuild_active.swap(true, Ordering::SeqCst) {
            return Err(StorageError::db(
                INDEX_REL_PATH,
                "search index rebuild is already running",
            ));
        }
        let result = self.rebuild_locked(&mut report);
        self.rebuild_active.store(false, Ordering::SeqCst);
        result
    }

    /// Reserves the single background rebuild slot so duplicate callers (for
    /// example StrictMode's double open) do not both try to rebuild.
    pub(crate) fn begin_background_rebuild(&self) -> bool {
        !self.rebuild_scheduled.swap(true, Ordering::SeqCst)
    }

    pub(crate) fn finish_background_rebuild(&self) {
        self.rebuild_scheduled.store(false, Ordering::SeqCst);
    }

    fn rebuild_locked<F>(&self, report: &mut F) -> Result<u32, StorageError>
    where
        F: FnMut(&IndexStatusView),
    {
        let _write = self.write_guard();
        *self.index_guard() = None;

        let db_path = self.index_path();
        self.remove_index_files(&db_path);
        self.set_status(IndexStatusView {
            state: "rebuilding".to_string(),
            done: 0,
            total: 0,
            page_count: 0,
            message: None,
        });
        report(&self.status_view());

        let mut index = match Index::create(&db_path) {
            Ok(index) => index,
            Err(err) => {
                self.set_status(IndexStatusView {
                    state: "unavailable".to_string(),
                    done: 0,
                    total: 0,
                    page_count: 0,
                    message: Some(err.to_string()),
                });
                report(&self.status_view());
                return Err(err);
            }
        };

        let root = self.root.clone();
        let result = index.rebuild_with_progress(&root, |done, total| {
            self.set_status(IndexStatusView {
                state: "rebuilding".to_string(),
                done,
                total,
                page_count: 0,
                message: None,
            });
            report(&self.status_view());
        });

        match result {
            Ok(count) => {
                let page_count = index.page_count().unwrap_or(count);
                *self.index_guard() = Some(index);
                self.set_status(IndexStatusView {
                    state: "ready".to_string(),
                    done: page_count,
                    total: page_count,
                    page_count,
                    message: None,
                });
                report(&self.status_view());
                Ok(count)
            }
            Err(err) => {
                self.set_status(IndexStatusView {
                    state: "unavailable".to_string(),
                    done: 0,
                    total: 0,
                    page_count: 0,
                    message: Some(err.to_string()),
                });
                report(&self.status_view());
                Err(err)
            }
        }
    }
}
