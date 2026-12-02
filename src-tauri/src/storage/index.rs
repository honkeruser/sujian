use std::collections::HashSet;
use std::path::{Path, PathBuf};

use rusqlite::types::Value;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension, Transaction};

use super::error::StorageError;
use super::frontmatter;
use crate::fsx::winpath;

pub const INDEX_REL_PATH: &str = ".sujian/index.db";
pub const INDEX_SCHEMA_VERSION: u32 = 3;

const MAX_TERMS: usize = 8;
const MAX_TERM_CHARS: usize = 64;
const EXCERPT_CHARS: usize = 200;
const MAX_TAGS: usize = 32;
const REBUILD_BATCH: usize = 100;

const SCHEMA_SQL: &str = r#"
CREATE TABLE meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
) STRICT;

CREATE TABLE pages (
    id TEXT PRIMARY KEY,
    path TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    notebook_rel_path TEXT NOT NULL,
    section_rel_path TEXT NOT NULL,
    created TEXT NOT NULL,
    updated TEXT NOT NULL,
    excerpt TEXT NOT NULL DEFAULT '',
    tags_text TEXT NOT NULL DEFAULT ''
) STRICT;

CREATE INDEX idx_pages_updated ON pages(updated DESC);
CREATE INDEX idx_pages_notebook ON pages(notebook_rel_path);
CREATE INDEX idx_pages_section ON pages(section_rel_path);

CREATE TABLE page_tags (
    page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    tag TEXT NOT NULL,
    PRIMARY KEY (page_id, tag)
) STRICT;

CREATE INDEX idx_page_tags_tag ON page_tags(tag);

CREATE VIRTUAL TABLE pages_fts USING fts5(
    page_id UNINDEXED,
    title,
    body,
    tags_text,
    tokenize = 'unicode61',
    prefix = '1 2 3 4'
);
"#;

pub struct Index {
    conn: Connection,
}

#[derive(Debug, Clone)]
pub struct PageRecord {
    pub id: String,
    pub rel_path: String,
    pub title: String,
    pub notebook_rel_path: String,
    pub section_rel_path: String,
    pub created: String,
    pub updated: String,
    pub excerpt: String,
    pub body_text: String,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct SearchHitRecord {
    pub id: String,
    pub rel_path: String,
    pub title: String,
    pub excerpt: String,
    pub updated: String,
    pub score: f64,
    pub notebook_rel_path: String,
    pub section_rel_path: String,
    pub title_hit: bool,
}

#[derive(Debug, Clone, Default)]
pub struct SearchFilters {
    pub notebook: Option<String>,
    pub section: Option<String>,
    pub tag: Option<String>,
    pub title_only: bool,
}

#[derive(Debug, Clone)]
pub struct SearchPage {
    pub hits: Vec<SearchHitRecord>,
    pub total: u64,
    pub mode: &'static str,
}

fn db_error(err: impl std::fmt::Display) -> StorageError {
    StorageError::db(INDEX_REL_PATH, err.to_string())
}

fn configure(conn: &Connection) -> Result<(), StorageError> {
    conn.busy_timeout(std::time::Duration::from_millis(3000))
        .map_err(db_error)?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA foreign_keys = ON;",
    )
    .map_err(db_error)
}

fn stamp_meta(conn: &Connection) -> Result<(), StorageError> {
    conn.execute(
        "INSERT INTO meta (key, value) VALUES ('schema_version', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![INDEX_SCHEMA_VERSION.to_string()],
    )
    .map_err(db_error)?;
    conn.execute(
        "INSERT INTO meta (key, value) VALUES ('built_at', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![super::workspace::now_iso()],
    )
    .map_err(db_error)?;
    Ok(())
}

impl Index {
    /// Creates a brand-new index database. The caller must remove any old file
    /// first so a stale schema can never be reused silently.
    pub fn create(db_path: &Path) -> Result<Self, StorageError> {
        let conn = Connection::open(db_path).map_err(db_error)?;
        configure(&conn)?;
        conn.execute_batch(SCHEMA_SQL).map_err(db_error)?;
        stamp_meta(&conn)?;
        Ok(Self { conn })
    }

    /// Opens an existing database only when its schema version and FTS table
    /// match the current build. A None result means the caller should rebuild.
    pub fn open_compatible(db_path: &Path) -> Result<Option<Self>, StorageError> {
        if !db_path.exists() {
            return Ok(None);
        }
        let conn = Connection::open(db_path).map_err(db_error)?;
        configure(&conn)?;
        let version: Option<String> = conn
            .query_row(
                "SELECT value FROM meta WHERE key = 'schema_version'",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(db_error)?;
        let expected = INDEX_SCHEMA_VERSION.to_string();
        if version.as_deref() != Some(expected.as_str()) {
            return Ok(None);
        }
        let fts_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master
                 WHERE type = 'table' AND name = 'pages_fts'",
                [],
                |row| row.get(0),
            )
            .map_err(db_error)?;
        if fts_count == 0 {
            return Ok(None);
        }
        Ok(Some(Self { conn }))
    }

    pub fn page_count(&self) -> Result<u32, StorageError> {
        let count: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM pages", [], |row| row.get(0))
            .map_err(db_error)?;
        Ok(count.max(0) as u32)
    }

    pub fn upsert(&mut self, record: &PageRecord) -> Result<(), StorageError> {
        let tx = self.conn.transaction().map_err(db_error)?;
        tx.execute(
            "DELETE FROM pages_fts WHERE page_id = ?1 OR page_id IN (
                SELECT id FROM pages WHERE path = ?2 AND id <> ?1
            )",
            params![record.id, record.rel_path],
        )
        .map_err(db_error)?;
        tx.execute(
            "DELETE FROM pages WHERE id = ?1 OR path = ?2",
            params![record.id, record.rel_path],
        )
        .map_err(db_error)?;
        insert_record(&tx, record)?;
        tx.commit().map_err(db_error)
    }

    pub fn remove_page(&mut self, page_id: &str) -> Result<(), StorageError> {
        let tx = self.conn.transaction().map_err(db_error)?;
        tx.execute("DELETE FROM pages_fts WHERE page_id = ?1", params![page_id])
            .map_err(db_error)?;
        tx.execute("DELETE FROM pages WHERE id = ?1", params![page_id])
            .map_err(db_error)?;
        tx.commit().map_err(db_error)
    }

    /// Removes every indexed page at or below a workspace-relative path.
    pub fn remove_under(&mut self, rel_prefix: &str) -> Result<(), StorageError> {
        let tx = self.conn.transaction().map_err(db_error)?;
        tx.execute(
            "DELETE FROM pages_fts WHERE page_id IN (
                SELECT id FROM pages WHERE path = ?1 OR (
                    substr(path, 1, length(?1)) = ?1
                    AND substr(path, length(?1) + 1, 1) = '/'
                )
            )",
            params![rel_prefix],
        )
        .map_err(db_error)?;
        tx.execute(
            "DELETE FROM pages WHERE path = ?1 OR (
                substr(path, 1, length(?1)) = ?1
                AND substr(path, length(?1) + 1, 1) = '/'
            )",
            params![rel_prefix],
        )
        .map_err(db_error)?;
        tx.commit().map_err(db_error)
    }

    pub fn tags(&self) -> Result<Vec<String>, StorageError> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT DISTINCT tag FROM page_tags
                 ORDER BY tag COLLATE NOCASE
                 LIMIT 1000",
            )
            .map_err(db_error)?;
        let rows = statement
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(db_error)?;
        let mut tags = Vec::new();
        for row in rows {
            tags.push(row.map_err(db_error)?);
        }
        Ok(tags)
    }

    pub fn search(
        &self,
        query: &str,
        filters: &SearchFilters,
        limit: u32,
        offset: u32,
    ) -> Result<SearchPage, StorageError> {
        let terms = split_terms(query);
        if terms.is_empty() {
            return Ok(SearchPage {
                hits: Vec::new(),
                total: 0,
                mode: if filters.title_only { "title" } else { "fts" },
            });
        }

        if filters.title_only {
            self.search_titles(&terms, filters, limit, offset)
        } else {
            self.search_combined(&terms, filters, limit, offset)
        }
    }

    fn search_combined(
        &self,
        terms: &[String],
        filters: &SearchFilters,
        limit: u32,
        offset: u32,
    ) -> Result<SearchPage, StorageError> {
        let mut params: Vec<Value> = Vec::new();
        let fts_index = push_text(&mut params, build_match_expression_terms(terms));
        let title_condition = title_condition(terms, &mut params);
        let filter_sql = filter_condition(filters, &mut params);

        let base_where = format!(
            "(f.id IS NOT NULL OR ({title_condition})){filter_sql}"
        );
        let count_sql = format!(
            "WITH fts_matches AS (
                SELECT page_id AS id
                FROM pages_fts
                WHERE pages_fts MATCH ?{fts_index}
            )
            SELECT COUNT(*)
            FROM pages p
            LEFT JOIN fts_matches f ON f.id = p.id
            WHERE {base_where}"
        );
        let total: i64 = self
            .conn
            .query_row(&count_sql, params_from_iter(params.iter()), |row| {
                row.get(0)
            })
            .map_err(db_error)?;

        let limit_index = push_int(&mut params, i64::from(limit));
        let offset_index = push_int(&mut params, i64::from(offset));
        let sql = format!(
            "WITH fts_matches AS (
                SELECT page_id AS id,
                       bm25(pages_fts, 0.0, 5.0, 1.0, 3.0) AS score,
                       snippet(pages_fts, 2, '«', '»', '…', 18) AS snippet
                FROM pages_fts
                WHERE pages_fts MATCH ?{fts_index}
            )
            SELECT p.id, p.path, p.title, p.notebook_rel_path, p.section_rel_path,
                   p.updated,
                   CASE WHEN ({title_condition}) THEN 0 ELSE 1 END AS title_rank,
                   COALESCE(f.snippet, p.excerpt) AS excerpt,
                   COALESCE(f.score, 0.0) AS score
            FROM pages p
            LEFT JOIN fts_matches f ON f.id = p.id
            WHERE {base_where}
            ORDER BY CASE WHEN ({title_condition}) THEN 0 ELSE 1 END ASC,
                     CASE WHEN ({title_condition}) THEN 0.0
                          ELSE COALESCE(f.score, 0.0) END ASC,
                     p.updated DESC
            LIMIT ?{limit_index} OFFSET ?{offset_index}"
        );
        let hits = self.query_hits(&sql, params)?;
        Ok(SearchPage {
            hits,
            total: total.max(0) as u64,
            mode: "fts",
        })
    }

    fn search_titles(
        &self,
        terms: &[String],
        filters: &SearchFilters,
        limit: u32,
        offset: u32,
    ) -> Result<SearchPage, StorageError> {
        let mut params: Vec<Value> = Vec::new();
        let title_condition = title_condition(terms, &mut params);
        let filter_sql = filter_condition(filters, &mut params);

        let count_sql = format!(
            "SELECT COUNT(*) FROM pages p WHERE ({title_condition}){filter_sql}"
        );
        let total: i64 = self
            .conn
            .query_row(&count_sql, params_from_iter(params.iter()), |row| {
                row.get(0)
            })
            .map_err(db_error)?;

        let limit_index = push_int(&mut params, i64::from(limit));
        let offset_index = push_int(&mut params, i64::from(offset));
        let sql = format!(
            "SELECT p.id, p.path, p.title, p.notebook_rel_path, p.section_rel_path,
                    p.updated, 0 AS title_rank, p.excerpt AS excerpt, 0.0 AS score
             FROM pages p
             WHERE ({title_condition}){filter_sql}
             ORDER BY p.updated DESC
             LIMIT ?{limit_index} OFFSET ?{offset_index}"
        );
        let hits = self.query_hits(&sql, params)?;
        Ok(SearchPage {
            hits,
            total: total.max(0) as u64,
            mode: "title",
        })
    }

    fn query_hits(
        &self,
        sql: &str,
        params: Vec<Value>,
    ) -> Result<Vec<SearchHitRecord>, StorageError> {
        let mut statement = self.conn.prepare(sql).map_err(db_error)?;
        let rows = statement
            .query_map(params_from_iter(params.iter()), |row| {
                Ok(SearchHitRecord {
                    id: row.get(0)?,
                    rel_path: row.get(1)?,
                    title: row.get(2)?,
                    notebook_rel_path: row.get(3)?,
                    section_rel_path: row.get(4)?,
                    updated: row.get(5)?,
                    title_hit: row.get::<_, i64>(6)? == 0,
                    excerpt: compact_snippet(&row.get::<_, String>(7)?),
                    score: row.get(8)?,
                })
            })
            .map_err(db_error)?;
        let mut hits = Vec::new();
        for row in rows {
            hits.push(row.map_err(db_error)?);
        }
        Ok(hits)
    }

    /// Rebuilds the whole index from Markdown files on disk and reports
    /// processed-page counts after each batch.
    pub fn rebuild_with_progress<F>(
        &mut self,
        root: &Path,
        mut progress: F,
    ) -> Result<u32, StorageError>
    where
        F: FnMut(u32, u32),
    {
        self.conn
            .execute_batch("DELETE FROM pages; DELETE FROM pages_fts;")
            .map_err(db_error)?;

        let files = collect_markdown(root);
        let total = files.len() as u32;
        progress(0, total);

        let mut seen = HashSet::new();
        let mut count = 0u32;
        let mut done = 0u32;
        for chunk in files.chunks(REBUILD_BATCH) {
            let tx = self.conn.transaction().map_err(db_error)?;
            for (rel_path, path) in chunk {
                done += 1;
                let Ok(text) = std::fs::read_to_string(path) else {
                    eprintln!("sujian: skipped unreadable page while indexing: {rel_path}");
                    continue;
                };
                let record = record_from_text(rel_path, &text);
                if !seen.insert(record.id.clone()) {
                    eprintln!("sujian: duplicate page id while indexing: {rel_path}");
                    continue;
                }
                insert_record(&tx, &record)?;
                count += 1;
            }
            tx.commit().map_err(db_error)?;
            progress(done, total);
        }
        self.conn
            .execute(
                "INSERT INTO meta (key, value) VALUES ('built_at', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![super::workspace::now_iso()],
            )
            .map_err(db_error)?;
        Ok(count)
    }

    #[cfg(test)]
    pub fn rebuild(&mut self, root: &Path) -> Result<u32, StorageError> {
        self.rebuild_with_progress(root, |_, _| {})
    }
}

fn insert_record(tx: &Transaction<'_>, record: &PageRecord) -> Result<(), StorageError> {
    let tags_text = record.tags.join(" ");
    tx.execute(
        "INSERT INTO pages (
            id, path, title, notebook_rel_path, section_rel_path,
            created, updated, excerpt, tags_text
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            record.id,
            record.rel_path,
            record.title,
            record.notebook_rel_path,
            record.section_rel_path,
            record.created,
            record.updated,
            record.excerpt,
            tags_text
        ],
    )
    .map_err(db_error)?;
    for tag in &record.tags {
        tx.execute(
            "INSERT OR IGNORE INTO page_tags (page_id, tag) VALUES (?1, ?2)",
            params![record.id, tag],
        )
        .map_err(db_error)?;
    }
    tx.execute(
        "INSERT INTO pages_fts (page_id, title, body, tags_text)
         VALUES (?1, ?2, ?3, ?4)",
        params![
            record.id,
            record.title,
            segment_cjk(&record.body_text),
            tags_text
        ],
    )
    .map_err(db_error)?;
    Ok(())
}

fn collect_markdown(root: &Path) -> Vec<(String, PathBuf)> {
    let walker = walkdir::WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|entry| {
            if entry.depth() == 0 {
                return true;
            }
            if !entry.file_type().is_dir() {
                return true;
            }
            let name = entry.file_name().to_string_lossy();
            !(name == ".sujian" || name.starts_with('.'))
        });

    let mut files = Vec::new();
    for entry in walker.filter_map(Result::ok) {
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
        let Ok(rel_path) = winpath::rel_string(root, entry.path()) else {
            eprintln!("sujian: skipped index entry with non-UTF-8 path");
            continue;
        };
        files.push((rel_path, entry.path().to_path_buf()));
    }
    files
}

/// Counts Markdown files that should appear in the index.
pub fn count_markdown(root: &Path) -> usize {
    collect_markdown(root).len()
}

/// Builds a page record from raw file text without touching the file.
pub fn record_from_text(rel_path: &str, text: &str) -> PageRecord {
    let stem = winpath::file_stem(rel_path);
    let (notebook_rel_path, section_rel_path) = location_parts(rel_path);
    let now = super::workspace::now_iso();

    match frontmatter::parse_document(text) {
        Ok(document) => {
            let frontmatter = document.frontmatter;
            let id = frontmatter
                .as_ref()
                .map(|fm| fm.id.trim().to_string())
                .filter(|id| !id.is_empty())
                .unwrap_or_else(|| format!("path:{rel_path}"));
            let title = frontmatter
                .as_ref()
                .map(|fm| fm.title.trim().to_string())
                .filter(|title| !title.is_empty())
                .unwrap_or_else(|| stem.clone());
            let created = frontmatter
                .as_ref()
                .map(|fm| fm.created.clone())
                .filter(|value| !value.is_empty())
                .unwrap_or_else(|| now.clone());
            let updated = frontmatter
                .as_ref()
                .map(|fm| fm.updated.clone())
                .filter(|value| !value.is_empty())
                .unwrap_or_else(|| now.clone());
            let tags = frontmatter
                .as_ref()
                .map(|fm| normalize_tags(&fm.tags))
                .unwrap_or_default();
            let body_text = frontmatter::plain_text(&document.body);
            PageRecord {
                id,
                rel_path: rel_path.to_string(),
                title,
                notebook_rel_path,
                section_rel_path,
                created,
                updated,
                excerpt: body_text.chars().take(EXCERPT_CHARS).collect(),
                body_text,
                tags,
            }
        }
        Err(_) => {
            let body_text = frontmatter::plain_text(text);
            PageRecord {
                id: format!("path:{rel_path}"),
                rel_path: rel_path.to_string(),
                title: stem,
                notebook_rel_path,
                section_rel_path,
                created: now.clone(),
                updated: now,
                excerpt: body_text.chars().take(EXCERPT_CHARS).collect(),
                body_text,
                tags: Vec::new(),
            }
        }
    }
}

fn normalize_tags(tags: &[String]) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut normalized = Vec::new();
    for tag in tags {
        let tag = tag.trim();
        if tag.is_empty() {
            continue;
        }
        if seen.insert(tag.to_string()) {
            normalized.push(tag.to_string());
        }
        if normalized.len() >= MAX_TAGS {
            break;
        }
    }
    normalized
}

fn location_parts(rel_path: &str) -> (String, String) {
    let mut parts = rel_path.split('/');
    let notebook = parts.next().unwrap_or_default().to_string();
    let section = parts.next().unwrap_or_default().to_string();
    let section_rel_path = if notebook.is_empty() {
        section
    } else if section.is_empty() {
        notebook.clone()
    } else {
        format!("{notebook}/{section}")
    };
    (notebook, section_rel_path)
}

fn is_separator(ch: char) -> bool {
    ch.is_ascii_punctuation()
        || matches!(
            ch,
            '，' | '。'
                | '、'
                | '；'
                | '：'
                | '？'
                | '！'
                | '“'
                | '”'
                | '‘'
                | '’'
                | '（'
                | '）'
                | '《'
                | '》'
                | '【'
                | '】'
                | '…'
                | '—'
        )
}

fn split_terms(query: &str) -> Vec<String> {
    let mut terms: Vec<String> = Vec::new();
    let mut current = String::new();
    for ch in query.chars() {
        if ch.is_whitespace() || is_separator(ch) {
            if !current.is_empty() {
                terms.push(std::mem::take(&mut current));
            }
        } else {
            current.push(ch);
        }
    }
    if !current.is_empty() {
        terms.push(current);
    }
    terms
        .into_iter()
        .take(MAX_TERMS)
        .map(|term| term.chars().take(MAX_TERM_CHARS).collect())
        .filter(|term: &String| !term.is_empty())
        .collect()
}

fn build_match_expression_terms(terms: &[String]) -> String {
    terms
        .iter()
        .map(|term| {
            let segmented = segment_cjk(term);
            let tokens: Vec<&str> = segmented.split_whitespace().collect();
            if tokens.is_empty() {
                return String::new();
            }
            format!("\"{}\"*", tokens.join(" ").replace('"', "\"\""))
        })
        .filter(|expression| !expression.is_empty())
        .collect::<Vec<_>>()
        .join(" AND ")
}

fn is_cjk(ch: char) -> bool {
    matches!(
        ch,
        '\u{3400}'..='\u{4DBF}'
            | '\u{4E00}'..='\u{9FFF}'
            | '\u{F900}'..='\u{FAFF}'
            | '\u{3040}'..='\u{30FF}'
    )
}

/// Adds spaces between CJK characters so unicode61 emits one token per
/// character. This makes arbitrary Chinese substrings searchable without a
/// full-table scan; Latin text is left untouched.
fn segment_cjk(text: &str) -> String {
    let mut output = String::with_capacity(text.len() * 2);
    for ch in text.chars() {
        if is_cjk(ch) {
            if !output.is_empty() && !output.ends_with(' ') {
                output.push(' ');
            }
            output.push(ch);
            output.push(' ');
        } else {
            output.push(ch);
        }
    }
    output.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn compact_snippet(snippet: &str) -> String {
    let chars: Vec<char> = snippet.chars().collect();
    let mut output = String::with_capacity(snippet.len());
    for (index, ch) in chars.iter().enumerate() {
        if *ch == ' ' {
            let previous = output.chars().last();
            let next = chars[index + 1..].iter().find(|value| **value != ' ');
            let joins = match (previous, next) {
                (Some(left), Some(right)) => {
                    (is_cjk(left) && (is_cjk(*right) || *right == '«' || *right == '»'))
                        || ((left == '«' || left == '»') && is_cjk(*right))
                }
                _ => false,
            };
            if joins {
                continue;
            }
        }
        output.push(*ch);
    }
    output
}

fn title_condition(terms: &[String], params: &mut Vec<Value>) -> String {
    let mut indices = Vec::new();
    for term in terms {
        indices.push(push_text(params, format!("%{}%", escape_like(term))));
    }
    indices
        .iter()
        .map(|index| format!("p.title LIKE ?{index} ESCAPE '\\'"))
        .collect::<Vec<_>>()
        .join(" AND ")
}

fn filter_condition(filters: &SearchFilters, params: &mut Vec<Value>) -> String {
    let mut clauses = Vec::new();
    if let Some(notebook) = filters.notebook.as_deref().filter(|value| !value.is_empty()) {
        let index = push_text(params, notebook.to_string());
        clauses.push(format!("p.notebook_rel_path = ?{index}"));
    }
    if let Some(section) = filters.section.as_deref().filter(|value| !value.is_empty()) {
        let index = push_text(params, section.to_string());
        clauses.push(format!("p.section_rel_path = ?{index}"));
    }
    if let Some(tag) = filters.tag.as_deref().filter(|value| !value.is_empty()) {
        let index = push_text(params, tag.to_string());
        clauses.push(format!(
            "EXISTS (SELECT 1 FROM page_tags pt WHERE pt.page_id = p.id AND pt.tag = ?{index})"
        ));
    }
    if clauses.is_empty() {
        String::new()
    } else {
        format!(" AND {}", clauses.join(" AND "))
    }
}

fn escape_like(value: &str) -> String {
    let mut escaped = String::with_capacity(value.len());
    for ch in value.chars() {
        match ch {
            '\\' | '%' | '_' => {
                escaped.push('\\');
                escaped.push(ch);
            }
            _ => escaped.push(ch),
        }
    }
    escaped
}

fn push_text(params: &mut Vec<Value>, value: String) -> usize {
    params.push(Value::Text(value));
    params.len()
}

fn push_int(params: &mut Vec<Value>, value: i64) -> usize {
    params.push(Value::Integer(value));
    params.len()
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::{build_match_expression_terms, split_terms, Index, SearchFilters};
    use crate::storage::frontmatter::{render_document, Frontmatter};

    fn write_page(root: &Path, rel: &str, title: &str, body: &str, tags: &[&str]) {
        let path = root.join(rel.replace('/', "\\"));
        std::fs::create_dir_all(path.parent().expect("parent")).expect("create dirs");
        let frontmatter = Frontmatter {
            id: format!("ID-{rel}"),
            title: title.to_string(),
            created: "2026-12-01T10:00:00.000+08:00".to_string(),
            updated: "2026-12-01T11:00:00.000+08:00".to_string(),
            tags: tags.iter().map(|tag| tag.to_string()).collect(),
            extra: Default::default(),
        };
        let text = render_document(&frontmatter, body).expect("render");
        std::fs::write(path, text).expect("write page");
    }

    fn new_index(root: &Path) -> Index {
        Index::create(&root.join("index.db")).expect("create index")
    }

    #[test]
    fn rebuilds_and_finds_chinese_text() {
        let temp = tempfile::tempdir().expect("temp dir");
        let root = temp.path();
        write_page(root, "工作/项目/需求评审.md", "需求评审", "项目计划与排期", &[]);
        write_page(root, "生活/随手/购物清单.md", "购物清单", "牛奶 面包 咖啡", &[]);

        let mut index = new_index(root);
        let count = index.rebuild(root).expect("rebuild");
        assert_eq!(count, 2);

        let filters = SearchFilters::default();
        let hits = index.search("需求", &filters, 10, 0).expect("search title");
        assert_eq!(hits.total, 1);
        assert_eq!(hits.hits[0].title, "需求评审");
        assert_eq!(hits.hits[0].rel_path, "工作/项目/需求评审.md");
        assert!(hits.hits[0].title_hit);

        let hits = index.search("项目", &filters, 10, 0).expect("search body");
        assert_eq!(hits.total, 1);
        assert!(hits.hits[0].excerpt.contains("项目"));

        let hits = index.search("项", &filters, 10, 0).expect("search one character");
        assert_eq!(hits.total, 1);
        assert_eq!(hits.hits[0].title, "需求评审");

        let hits = index.search("计划", &filters, 10, 0).expect("title fallback");
        assert_eq!(hits.total, 1);
        assert_eq!(hits.hits[0].title, "需求评审");

        let hits = index.search("面包", &filters, 10, 0).expect("search second page");
        assert_eq!(hits.hits.len(), 1);
        assert_eq!(hits.hits[0].title, "购物清单");

        let hits = index.search("不存在的词", &filters, 10, 0).expect("miss");
        assert_eq!(hits.total, 0);
        assert!(hits.hits.is_empty());
    }

    #[test]
    fn ranks_title_hits_before_body_hits() {
        let temp = tempfile::tempdir().expect("temp dir");
        let root = temp.path();
        write_page(root, "工作/项目/标题命中.md", "项目计划", "无关正文", &[]);
        write_page(root, "工作/项目/正文命中.md", "排期说明", "项目 计划", &[]);

        let mut index = new_index(root);
        index.rebuild(root).expect("rebuild");
        let filters = SearchFilters::default();
        let hits = index.search("项目", &filters, 10, 0).expect("search");
        assert_eq!(hits.total, 2);
        assert_eq!(hits.hits[0].title, "项目计划");
        assert!(hits.hits[0].title_hit);
        assert!(!hits.hits[1].title_hit);
    }

    #[test]
    fn applies_notebook_section_tag_and_title_filters() {
        let temp = tempfile::tempdir().expect("temp dir");
        let root = temp.path();
        write_page(root, "工作/项目/方案.md", "方案", "项目 计划", &["重要"]);
        write_page(root, "工作/随手/方案二.md", "方案二", "项目 计划", &[]);
        write_page(root, "生活/项目/方案三.md", "方案三", "项目 计划", &["重要"]);

        let mut index = new_index(root);
        index.rebuild(root).expect("rebuild");

        let mut filters = SearchFilters {
            notebook: Some("工作".to_string()),
            ..SearchFilters::default()
        };
        assert_eq!(index.search("项目", &filters, 10, 0).expect("notebook").total, 2);

        filters.section = Some("工作/项目".to_string());
        assert_eq!(index.search("项目", &filters, 10, 0).expect("section").total, 1);

        let tag_filters = SearchFilters {
            tag: Some("重要".to_string()),
            ..SearchFilters::default()
        };
        assert_eq!(index.search("项目", &tag_filters, 10, 0).expect("tag").total, 2);

        let title_filters = SearchFilters {
            title_only: true,
            ..SearchFilters::default()
        };
        let hits = index.search("方案二", &title_filters, 10, 0).expect("title only");
        assert_eq!(hits.total, 1);
        assert_eq!(hits.hits[0].title, "方案二");
        assert_eq!(hits.mode, "title");
    }

    #[test]
    fn detects_schema_mismatch() {
        let temp = tempfile::tempdir().expect("temp dir");
        let path = temp.path().join("index.db");
        {
            let conn = rusqlite::Connection::open(&path).expect("open sqlite");
            conn.execute_batch(
                "CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
                 INSERT INTO meta (key, value) VALUES ('schema_version', '1');",
            )
            .expect("old schema");
        }
        assert!(Index::open_compatible(&path).expect("probe").is_none());
    }

    #[test]
    fn upsert_replaces_old_row_and_search_text() {
        let temp = tempfile::tempdir().expect("temp dir");
        let mut index = new_index(temp.path());
        let record = super::record_from_text(
            "工作/项目/旧标题.md",
            "---\nid: 01JBXQ8Z3K4M5N6P7Q8R9S0T1V\ntitle: 旧标题\ncreated: 2026-12-01T10:00:00.000+08:00\nupdated: 2026-12-01T10:00:00.000+08:00\ntags: []\n---\n\n旧正文 苹果",
        );
        index.upsert(&record).expect("upsert");
        let filters = SearchFilters::default();
        assert_eq!(index.search("苹果", &filters, 10, 0).expect("search").total, 1);

        let updated = super::record_from_text(
            "工作/项目/新标题.md",
            "---\nid: 01JBXQ8Z3K4M5N6P7Q8R9S0T1V\ntitle: 新标题\ncreated: 2026-12-01T10:00:00.000+08:00\nupdated: 2026-12-01T12:00:00.000+08:00\ntags: []\n---\n\n新正文 香蕉",
        );
        index.upsert(&updated).expect("upsert again");

        assert!(index.search("苹果", &filters, 10, 0).expect("search old").hits.is_empty());
        let hits = index.search("香蕉", &filters, 10, 0).expect("search new");
        assert_eq!(hits.hits.len(), 1);
        assert_eq!(hits.hits[0].title, "新标题");

        index.remove_under("工作").expect("remove under");
        assert!(index.search("香蕉", &filters, 10, 0).expect("search removed").hits.is_empty());
    }

    #[test]
    fn builds_anded_prefix_expressions() {
        assert_eq!(
            build_match_expression_terms(&split_terms("  项目 计划 ")),
            "\"项 目\"* AND \"计 划\"*"
        );
        assert!(split_terms("   ").is_empty());
        assert_eq!(
            build_match_expression_terms(&split_terms("a\"b")),
            "\"a\"* AND \"b\"*"
        );
    }
}

