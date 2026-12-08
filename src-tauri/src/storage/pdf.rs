use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use sha2::{Digest, Sha256};

use crate::fsx::{atomic, winpath};
use crate::model::{
    PageMeta, PdfAnnotationsFile, PdfAnnotationsSaved, PdfDocumentInfo,
};

use super::error::StorageError;
use super::frontmatter::{self, Frontmatter};
use super::workspace;
use super::Storage;

const MAX_PDF_BYTES: usize = 256 * 1024 * 1024;
const MAX_ANNOTATIONS_BYTES: usize = 32 * 1024 * 1024;
const MAX_SUMMARY_BYTES: usize = 16 * 1024 * 1024;
const MAX_ANNOTATION_ITEMS: usize = 100_000;
const PDF_META_KEY: &str = "sujianPdf";
const ASSET_PREFIX: &str = ".sujian/assets/";

pub fn info_from_frontmatter(frontmatter: &Frontmatter) -> Option<PdfDocumentInfo> {
    let value = frontmatter.extra.get(PDF_META_KEY)?;
    let info: PdfDocumentInfo = serde_yaml_ng::from_value(value.clone()).ok()?;
    if info.asset.trim().is_empty() || info.sha256.trim().is_empty() {
        return None;
    }
    Some(info)
}

fn validate_page_id(page_id: &str) -> Result<(), StorageError> {
    let valid = !page_id.is_empty()
        && page_id.chars().count() <= 64
        && page_id
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_');
    if !valid {
        return Err(StorageError::invalid_path(page_id));
    }
    Ok(())
}

/// Validates a PDF asset path such as assets/01HX/source.pdf (relative to
/// .sujian/). The asset must live in this page's own folder.
fn validate_asset_path(asset: &str, page_id: &str) -> Result<(), StorageError> {
    let segments = winpath::rel_segments(asset)?;
    if segments.len() != 3
        || segments[0] != "assets"
        || segments[1] != page_id
        || !segments[2].to_lowercase().ends_with(".pdf")
    {
        return Err(StorageError::invalid_path(asset));
    }
    Ok(())
}

fn asset_path(storage: &Storage, asset: &str) -> Result<PathBuf, StorageError> {
    storage.resolve(&format!(".sujian/{asset}"))
}

fn modified_ms(path: &Path) -> u64 {
    std::fs::metadata(path)
        .and_then(|metadata| metadata.modified())
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis().min(u128::from(u64::MAX)) as u64)
        .unwrap_or(0)
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    format!("{:x}", hasher.finalize())
}

fn read_page_frontmatter(
    storage: &Storage,
    rel_path: &str,
) -> Result<(String, Frontmatter, String, String), StorageError> {
    let rel = super::fs_repo::normalize_page_rel(rel_path)?;
    let path = storage.resolve(&rel)?;
    if !path.is_file() {
        return Err(StorageError::not_found(rel, "page does not exist"));
    }
    let text =
        std::fs::read_to_string(&path).map_err(|err| StorageError::io_rel(&rel, &err))?;
    let document = frontmatter::parse_document(&text)
        .map_err(|err| StorageError::parse_error(rel.clone(), err))?;
    let stem = winpath::file_stem(&rel);
    let mut meta = document.frontmatter.unwrap_or_default();
    super::fs_repo::fill_missing_frontmatter(&mut meta, &stem);
    Ok((rel, meta, document.body, text))
}

fn page_pdf_info(
    storage: &Storage,
    rel_path: &str,
) -> Result<(String, Frontmatter, PdfDocumentInfo), StorageError> {
    let (rel, frontmatter, _body, _text) = read_page_frontmatter(storage, rel_path)?;
    let info = info_from_frontmatter(&frontmatter)
        .ok_or_else(|| StorageError::unsupported_format(rel.clone(), "page is not a PDF document"))?;
    validate_page_id(&frontmatter.id)?;
    validate_asset_path(&info.asset, &frontmatter.id)?;
    Ok((rel, frontmatter, info))
}

fn pdf_meta_value(info: &PdfDocumentInfo) -> serde_yaml_ng::Value {
    let mut mapping = serde_yaml_ng::Mapping::new();
    mapping.insert(
        serde_yaml_ng::Value::String("asset".to_string()),
        serde_yaml_ng::Value::String(info.asset.clone()),
    );
    mapping.insert(
        serde_yaml_ng::Value::String("sha256".to_string()),
        serde_yaml_ng::Value::String(info.sha256.clone()),
    );
    mapping.insert(
        serde_yaml_ng::Value::String("sourceName".to_string()),
        serde_yaml_ng::Value::String(info.source_name.clone()),
    );
    mapping.insert(
        serde_yaml_ng::Value::String("importedAt".to_string()),
        serde_yaml_ng::Value::String(info.imported_at.clone()),
    );
    serde_yaml_ng::Value::Mapping(mapping)
}

fn write_pdf_metadata(
    storage: &Storage,
    rel_path: &str,
    info: &PdfDocumentInfo,
) -> Result<(), StorageError> {
    let _write = storage.write_guard();
    let (rel, mut frontmatter, body, _text) =
        read_page_frontmatter(storage, rel_path)
            .map_err(|_| StorageError::internal("pdf page lost"))?;
    frontmatter
        .extra
        .insert(PDF_META_KEY.to_string(), pdf_meta_value(info));
    let rendered = frontmatter::render_document(&frontmatter, &body).map_err(StorageError::internal)?;
    let path = storage.resolve(&rel)?;
    atomic::write_atomic(&path, rendered.as_bytes())?;
    Ok(())
}

/// Copies a user-selected PDF into the workspace and creates a Markdown-backed
/// page that points at it. The source file is never modified.
pub fn import(
    storage: &Storage,
    section_rel_path: &str,
    source_path: &str,
) -> Result<PageMeta, StorageError> {
    let source = Path::new(source_path);
    if !source.is_absolute() {
        return Err(StorageError::invalid_path(source_path));
    }
    if !source.is_file() {
        return Err(StorageError::not_found(source_path, "PDF file does not exist"));
    }
    let extension = source
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if extension != "pdf" {
        return Err(StorageError::unsupported_format(
            source_path,
            "only PDF files can be imported",
        ));
    }
    let metadata = std::fs::metadata(source).map_err(|err| StorageError::io(Some(source), &err))?;
    if metadata.len() > MAX_PDF_BYTES as u64 {
        return Err(StorageError::asset_too_large(source_path, MAX_PDF_BYTES));
    }
    let bytes = std::fs::read(source).map_err(|err| StorageError::io(Some(source), &err))?;
    let header_len = bytes.len().min(1024);
    if !bytes[..header_len]
        .windows(5)
        .any(|window| window == b"%PDF-")
    {
        return Err(StorageError::unsupported_format(
            source_path,
            "file content is not a PDF document",
        ));
    }

    let source_name = source
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("document.pdf")
        .to_string();
    let title = source
        .file_stem()
        .and_then(|name| name.to_str())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("PDF 文档");

    let meta = super::fs_repo::create_page(storage, section_rel_path, Some(title))?;
    validate_page_id(&meta.id)?;

    let asset = format!("assets/{}/source.pdf", meta.id);
    {
        let _write = storage.write_guard();
        let dir = storage.resolve(&format!(".sujian/assets/{}", meta.id))?;
        std::fs::create_dir_all(&dir).map_err(|err| StorageError::io(Some(&dir), &err))?;
        let path = asset_path(storage, &asset)?;
        atomic::write_atomic_new(&path, &bytes)?;
    }

    let info = PdfDocumentInfo {
        asset,
        sha256: sha256_hex(&bytes),
        source_name,
        imported_at: workspace::now_iso(),
    };
    write_pdf_metadata(storage, &meta.rel_path, &info)?;
    Ok(meta)
}

/// Reads the binary for a PDF-backed page. The page id and asset path are
/// validated against the frontmatter so a page cannot point outside its own
/// asset folder.
pub fn read(storage: &Storage, rel_path: &str) -> Result<Vec<u8>, StorageError> {
    let (_rel, _frontmatter, info) = page_pdf_info(storage, rel_path)?;
    let path = asset_path(storage, &info.asset)?;
    if !path.is_file() {
        return Err(StorageError::asset_not_found(&info.asset));
    }
    let metadata = std::fs::metadata(&path).map_err(|err| StorageError::io(Some(&path), &err))?;
    if metadata.len() > MAX_PDF_BYTES as u64 {
        return Err(StorageError::asset_too_large(&info.asset, MAX_PDF_BYTES));
    }
    std::fs::read(&path).map_err(|err| StorageError::io(Some(&path), &err))
}

fn annotations_rel(page_id: &str) -> String {
    format!("{ASSET_PREFIX}{page_id}/pdf-annotations.json")
}

fn count_items(document: &serde_json::Value) -> Result<u32, StorageError> {
    let Some(pages) = document.get("pages").and_then(serde_json::Value::as_object) else {
        return Err(StorageError::parse_error(
            "pdf-annotations",
            "annotations must contain a pages object",
        ));
    };
    if pages.len() > 10_000 {
        return Err(StorageError::asset_too_large(
            "pdf-annotations",
            MAX_ANNOTATIONS_BYTES,
        ));
    }
    let mut total: usize = 0;
    for page in pages.values() {
        let Some(page) = page.as_object() else {
            return Err(StorageError::parse_error(
                "pdf-annotations",
                "every page entry must be an object",
            ));
        };
        for key in ["items", "markups", "notes"] {
            if let Some(list) = page.get(key).and_then(serde_json::Value::as_array) {
                total = total.saturating_add(list.len());
            }
        }
    }
    if total > MAX_ANNOTATION_ITEMS {
        return Err(StorageError::asset_too_large(
            "pdf-annotations",
            MAX_ANNOTATIONS_BYTES,
        ));
    }
    u32::try_from(total).map_err(|_| StorageError::internal("annotation count overflow"))
}

pub fn save_annotations(
    storage: &Storage,
    rel_path: &str,
    document: &serde_json::Value,
) -> Result<PdfAnnotationsSaved, StorageError> {
    let (rel, frontmatter, info) = page_pdf_info(storage, rel_path)?;
    let _write = storage.write_guard();
    let Some(_pages) = document.get("pages").and_then(serde_json::Value::as_object) else {
        return Err(StorageError::parse_error(
            "pdf-annotations",
            "annotations must contain a pages object",
        ));
    };
    let item_count = count_items(document)?;

    let page_id = frontmatter.id.clone();
    let rel_asset = annotations_rel(&page_id);
    let dir = storage.resolve(&format!(".sujian/assets/{page_id}"))?;
    std::fs::create_dir_all(&dir).map_err(|err| StorageError::io(Some(&dir), &err))?;

    let updated = workspace::now_iso();
    let mut wrapper = document.clone();
    if let Some(record) = wrapper.as_object_mut() {
        record.insert("version".to_string(), serde_json::json!(1));
        record.insert(
            "kind".to_string(),
            serde_json::json!("pdf-annotations"),
        );
        record.insert("pageId".to_string(), serde_json::json!(page_id));
        record.insert("sha256".to_string(), serde_json::json!(info.sha256));
        record.insert("updated".to_string(), serde_json::json!(updated));
    }
    let bytes = serde_json::to_vec(&wrapper)
        .map_err(|err| StorageError::parse_error(rel.clone(), err.to_string()))?;
    if bytes.len() > MAX_ANNOTATIONS_BYTES {
        return Err(StorageError::asset_too_large(&rel_asset, MAX_ANNOTATIONS_BYTES));
    }
    let path = storage.resolve(&rel_asset)?;
    atomic::write_atomic(&path, &bytes)?;

    Ok(PdfAnnotationsSaved {
        file: rel_asset,
        page_id,
        updated,
        mtime_ms: modified_ms(&path),
        item_count,
    })
}

pub fn load_annotations(
    storage: &Storage,
    rel_path: &str,
) -> Result<Option<PdfAnnotationsFile>, StorageError> {
    let (_rel, frontmatter, _info) = page_pdf_info(storage, rel_path)?;
    let page_id = frontmatter.id.clone();
    let rel_asset = annotations_rel(&page_id);
    let path = storage.resolve(&rel_asset)?;
    if !path.is_file() {
        return Ok(None);
    }
    let metadata = std::fs::metadata(&path).map_err(|err| StorageError::io(Some(&path), &err))?;
    if metadata.len() > MAX_ANNOTATIONS_BYTES as u64 {
        return Err(StorageError::asset_too_large(&rel_asset, MAX_ANNOTATIONS_BYTES));
    }
    let raw = std::fs::read_to_string(&path).map_err(|err| StorageError::io(Some(&path), &err))?;
    let data: serde_json::Value = serde_json::from_str(&raw)
        .map_err(|err| StorageError::parse_error(&rel_asset, err.to_string()))?;
    let item_count = count_items(&data).unwrap_or(0);
    let updated = data
        .get("updated")
        .and_then(serde_json::Value::as_str)
        .map(str::to_string);
    Ok(Some(PdfAnnotationsFile {
        file: rel_asset,
        page_id,
        data,
        updated,
        mtime_ms: modified_ms(&path),
        item_count,
    }))
}

/// Writes a Markdown summary chosen through the native save dialog. The page
/// must still exist as a PDF and the destination must be a .md file.
pub fn export_summary(
    storage: &Storage,
    rel_path: &str,
    dest_path: &str,
    markdown: &str,
) -> Result<String, StorageError> {
    page_pdf_info(storage, rel_path)?;
    let dest = Path::new(dest_path);
    if !dest.is_absolute() {
        return Err(StorageError::invalid_path(dest_path));
    }
    let extension = dest
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if extension != "md" {
        return Err(StorageError::unsupported_format(
            dest_path,
            "summary export must be a Markdown file",
        ));
    }
    if markdown.len() > MAX_SUMMARY_BYTES {
        return Err(StorageError::asset_too_large(dest_path, MAX_SUMMARY_BYTES));
    }
    if let Some(parent) = dest.parent() {
        if !parent.is_dir() {
            return Err(StorageError::not_found(dest_path, "export folder does not exist"));
        }
    }
    atomic::write_atomic(dest, markdown.as_bytes())?;
    Ok(winpath::display_path(dest))
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use tempfile::TempDir;

    use super::{
        import, load_annotations, read, save_annotations,
    };
    use crate::storage::Storage;

    fn workspace() -> (TempDir, Storage) {
        let temp = TempDir::new().expect("temp dir");
        let root = temp.path().join("我的笔记");
        std::fs::create_dir_all(root.join(".sujian/assets")).expect("assets");
        std::fs::create_dir_all(root.join(".sujian/history")).expect("history");
        std::fs::create_dir_all(root.join(".sujian/trash")).expect("trash");
        std::fs::create_dir_all(root.join("工作/文档")).expect("section");
        std::fs::write(
            root.join("工作/文档/section.json"),
            r#"{"schemaVersion":1,"id":"01SEC","name":"文档","order":100}"#,
        )
        .expect("section meta");
        let storage = Storage::open(root).expect("open storage");
        (temp, storage)
    }

    fn pdf_bytes() -> Vec<u8> {
        b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n".to_vec()
    }

    #[test]
    fn imports_pdf_and_round_trips_annotations() {
        let (temp, storage) = workspace();
        let source = temp.path().join("需求说明.pdf");
        std::fs::write(&source, pdf_bytes()).expect("pdf");
        let meta = import(&storage, "工作/文档", &source.to_string_lossy()).expect("import");
        assert_eq!(meta.title, "需求说明");

        let bytes = read(&storage, &meta.rel_path).expect("read pdf");
        assert_eq!(bytes, pdf_bytes());

        let document = json!({
            "pages": {
                "0": {
                    "items": [{ "id": "s1", "type": "stroke", "tool": "pen", "color": "red", "size": 3, "points": [[0.1, 0.2, 0.5]] }],
                    "markups": [{ "id": "m1", "kind": "highlight", "rects": [], "text": "重点" }],
                    "notes": [{ "id": "n1", "x": 0.5, "y": 0.5, "content": "复核" }]
                }
            }
        });
        let saved = save_annotations(&storage, &meta.rel_path, &document).expect("save");
        assert_eq!(saved.item_count, 3);
        assert_eq!(saved.file, format!(".sujian/assets/{}/pdf-annotations.json", meta.id));
        let loaded = load_annotations(&storage, &meta.rel_path)
            .expect("load")
            .expect("present");
        assert_eq!(loaded.page_id, meta.id);
        assert_eq!(loaded.data["pages"]["0"]["notes"][0]["content"], "复核");
        assert_eq!(loaded.item_count, 3);
    }

    #[test]
    fn rejects_non_pdf_sources() {
        let (temp, storage) = workspace();
        let source = temp.path().join("fake.pdf");
        std::fs::write(&source, b"not a pdf").expect("fake");
        let error = import(&storage, "工作/文档", &source.to_string_lossy())
            .expect_err("must reject");
        assert_eq!(error.code, crate::storage::error::ErrorCode::UnsupportedFormat);
    }
}

