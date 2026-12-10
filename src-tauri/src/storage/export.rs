use std::path::{Path, PathBuf};

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;

use crate::fsx::{atomic, winpath};

use super::error::StorageError;
use super::fs_repo;
use super::Storage;

const MAX_SVG_BYTES: usize = 10 * 1024 * 1024;
const MAX_PNG_BYTES: usize = 64 * 1024 * 1024;
const MAX_PDF_BYTES: usize = 512 * 1024 * 1024;
const PNG_SIGNATURE: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];
const PDF_SIGNATURE: &[u8] = b"%PDF-";

fn export_dir(raw: &str) -> Result<PathBuf, StorageError> {
    let path = Path::new(raw.trim());
    if !path.is_absolute() {
        return Err(StorageError::new(
            super::error::ErrorCode::ExportFailed,
            "export folder must be an absolute path",
        )
        .with_path(raw));
    }
    let canonical = std::fs::canonicalize(path).map_err(|err| {
        StorageError::new(
            super::error::ErrorCode::ExportFailed,
            format!("export folder is not available: {err}"),
        )
        .with_path(winpath::display_path(path))
    })?;
    if !canonical.is_dir() {
        return Err(StorageError::new(
            super::error::ErrorCode::ExportFailed,
            "export target is not a folder",
        )
        .with_path(winpath::display_path(&canonical)));
    }
    Ok(canonical)
}

fn copy_tree(source: &Path, target: &Path, written: &mut Vec<String>) -> Result<(), StorageError> {
    std::fs::create_dir_all(target).map_err(|err| StorageError::io(Some(target), &err))?;
    let entries = std::fs::read_dir(source).map_err(|err| StorageError::io(Some(source), &err))?;
    for entry in entries.flatten() {
        let path = entry.path();
        if entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false) {
            copy_tree(&path, &target.join(entry.file_name()), written)?;
            continue;
        }
        let original_name = entry.file_name().to_string_lossy().to_string();
        let (base, extension) = match original_name.rsplit_once('.') {
            Some((base, extension)) if !base.is_empty() => {
                (base.to_string(), Some(extension.to_string()))
            }
            _ => (original_name.clone(), None),
        };
        let file_name = winpath::unique_member_name(&base, extension.as_deref(), target);
        let destination = target.join(&file_name);
        std::fs::copy(&path, &destination).map_err(|err| StorageError::io(Some(&path), &err))?;
        written.push(winpath::display_path(&destination));
    }
    Ok(())
}

fn output_file(raw: &str, extension: &str) -> Result<PathBuf, StorageError> {
    let path = Path::new(raw.trim());
    if !path.is_absolute() {
        return Err(StorageError::new(
            super::error::ErrorCode::ExportFailed,
            "export file must be an absolute path",
        )
        .with_path(raw));
    }
    let parent = path.parent().ok_or_else(|| {
        StorageError::new(
            super::error::ErrorCode::ExportFailed,
            "export file has no parent folder",
        )
        .with_path(raw)
    })?;
    let parent = std::fs::canonicalize(parent).map_err(|err| {
        StorageError::new(
            super::error::ErrorCode::ExportFailed,
            format!("export folder is not available: {err}"),
        )
        .with_path(winpath::display_path(parent))
    })?;
    if !parent.is_dir() {
        return Err(StorageError::new(
            super::error::ErrorCode::ExportFailed,
            "export target is not a folder",
        )
        .with_path(winpath::display_path(&parent)));
    }
    let mut name = path
        .file_name()
        .map(|value| value.to_os_string())
        .ok_or_else(|| StorageError::invalid_path(raw))?;
    let candidate = Path::new(&name);
    if !candidate
        .extension()
        .and_then(|value| value.to_str())
        .is_some_and(|value| value.eq_ignore_ascii_case(extension))
    {
        name = format!("{}.{extension}", candidate.to_string_lossy()).into();
    }
    let target = parent.join(name);
    if target.is_dir() {
        return Err(StorageError::new(
            super::error::ErrorCode::ExportFailed,
            "export target is a folder",
        )
        .with_path(winpath::display_path(&target)));
    }
    Ok(target)
}

fn same_file(target: &Path, candidate: &Path) -> bool {
    if target == candidate {
        return true;
    }
    let Ok(target) = std::fs::canonicalize(target) else {
        return false;
    };
    let Ok(candidate) = std::fs::canonicalize(candidate) else {
        return false;
    };
    target == candidate
}

/// Writes a rendered HTML document to the file chosen by the user.
pub fn export_html(
    storage: &Storage,
    rel_path: &str,
    dest_path: &str,
    html: &str,
) -> Result<String, StorageError> {
    fs_repo::read_page(storage, rel_path)?;
    let target = output_file(dest_path, "html")?;
    atomic::write_atomic(&target, html.as_bytes())?;
    Ok(winpath::display_path(&target))
}

/// Writes a rasterized page image (base64 encoded PNG) to the chosen path.
pub fn export_png(
    storage: &Storage,
    rel_path: &str,
    dest_path: &str,
    data_base64: &str,
) -> Result<String, StorageError> {
    fs_repo::read_page(storage, rel_path)?;
    let bytes = BASE64.decode(data_base64.trim()).map_err(|_| {
        StorageError::new(
            super::error::ErrorCode::ExportFailed,
            "PNG payload is not valid base64",
        )
        .with_path(dest_path)
    })?;
    if bytes.len() > MAX_PNG_BYTES {
        return Err(StorageError::new(
            super::error::ErrorCode::ExportFailed,
            format!("PNG payload exceeds {} bytes", MAX_PNG_BYTES),
        )
        .with_path(dest_path));
    }
    if !bytes.starts_with(&PNG_SIGNATURE) {
        return Err(StorageError::new(
            super::error::ErrorCode::ExportFailed,
            "PNG payload has an invalid header",
        )
        .with_path(dest_path));
    }
    let target = output_file(dest_path, "png")?;
    atomic::write_atomic(&target, &bytes)?;
    Ok(winpath::display_path(&target))
}

/// Writes an annotated PDF copy to the path chosen by the user.
pub fn export_pdf(
    storage: &Storage,
    rel_path: &str,
    dest_path: &str,
    data_base64: &str,
) -> Result<String, StorageError> {
    let content = fs_repo::read_page(storage, rel_path)?;
    let page_file = storage.resolve(rel_path)?;
    let source_pdf = content
        .pdf
        .as_ref()
        .map(|info| storage.resolve(&format!(".sujian/{}", info.asset)))
        .transpose()?;
    let bytes = BASE64.decode(data_base64.trim()).map_err(|_| {
        StorageError::new(
            super::error::ErrorCode::ExportFailed,
            "PDF payload is not valid base64",
        )
        .with_path(dest_path)
    })?;
    if bytes.len() > MAX_PDF_BYTES {
        return Err(StorageError::new(
            super::error::ErrorCode::ExportFailed,
            format!("PDF payload exceeds {} bytes", MAX_PDF_BYTES),
        )
        .with_path(dest_path));
    }
    if !bytes.starts_with(PDF_SIGNATURE) {
        return Err(StorageError::new(
            super::error::ErrorCode::ExportFailed,
            "PDF payload has an invalid header",
        )
        .with_path(dest_path));
    }
    let target = output_file(dest_path, "pdf")?;
    if same_file(&target, &page_file)
        || source_pdf
            .as_ref()
            .is_some_and(|source| same_file(&target, source))
    {
        return Err(StorageError::new(
            super::error::ErrorCode::ExportFailed,
            "refusing to overwrite the source PDF",
        )
        .with_path(winpath::display_path(&target)));
    }
    atomic::write_atomic(&target, &bytes)?;
    Ok(winpath::display_path(&target))
}

/// Reads a mindmap/draw SVG thumbnail for embedding into an exported page.
pub fn read_svg_asset(storage: &Storage, rel_path: &str) -> Result<String, StorageError> {
    if !rel_path.starts_with(".sujian/assets/") {
        return Err(StorageError::invalid_path(rel_path));
    }
    let extension = Path::new(rel_path)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("");
    if !extension.eq_ignore_ascii_case("svg") {
        return Err(StorageError::unsupported_format(
            rel_path,
            "only SVG thumbnails can be read",
        ));
    }
    let path = storage.resolve(rel_path)?;
    if !path.is_file() {
        return Err(StorageError::asset_not_found(rel_path));
    }
    let metadata = std::fs::metadata(&path).map_err(|err| StorageError::io(Some(&path), &err))?;
    if metadata.len() > MAX_SVG_BYTES as u64 {
        return Err(StorageError::asset_too_large(rel_path, MAX_SVG_BYTES));
    }
    let text = std::fs::read_to_string(&path).map_err(|err| StorageError::io(Some(&path), &err))?;
    let trimmed = text.trim_start_matches('\u{feff}').trim_start();
    if !(trimmed.starts_with("<svg") || trimmed.starts_with("<?xml")) {
        return Err(StorageError::unsupported_format(
            rel_path,
            "asset is not an SVG image",
        ));
    }
    Ok(text)
}

/// Exports one page and its assets as a self-contained Markdown package.
pub fn export_page(
    storage: &Storage,
    rel_path: &str,
    dest_dir: &str,
) -> Result<Vec<String>, StorageError> {
    let content = fs_repo::read_page(storage, rel_path)?;
    let destination = export_dir(dest_dir)?;
    let source_rel = content.meta.rel_path.clone();
    let source = storage.resolve(&source_rel)?;
    let raw =
        std::fs::read_to_string(&source).map_err(|err| StorageError::io_rel(&source_rel, &err))?;

    // A single-page export puts the page at the package root, so workspace
    // absolute asset links become package-relative.
    let exported = raw.replace(".sujian/assets/", "assets/");
    let title = winpath::sanitize_name(&content.meta.title);
    let file_name = winpath::unique_member_name(&title, Some("md"), &destination);
    let page_path = destination.join(&file_name);
    atomic::write_atomic(&page_path, exported.as_bytes())?;

    let mut written = vec![winpath::display_path(&page_path)];
    let assets_source = storage
        .root()
        .join(".sujian")
        .join("assets")
        .join(&content.meta.id);
    if assets_source.is_dir() {
        let assets_target = destination.join("assets").join(&content.meta.id);
        copy_tree(&assets_source, &assets_target, &mut written)?;
    }
    Ok(written)
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use tempfile::TempDir;

    use super::{export_page, export_pdf, export_png};
    use crate::storage::fs_repo::{create_notebook, create_page, create_section, save_page};
    use crate::storage::Storage;

    fn workspace() -> (TempDir, Arc<Storage>) {
        let temp = TempDir::new().expect("temp dir");
        let root = temp.path().join("我的笔记");
        std::fs::create_dir_all(root.join(".sujian/assets")).expect("assets");
        std::fs::create_dir_all(root.join(".sujian/history")).expect("history");
        std::fs::create_dir_all(root.join(".sujian/trash")).expect("trash");
        let storage = Storage::open(root).expect("open storage");
        (temp, Arc::new(storage))
    }

    #[test]
    fn exports_page_markdown_and_assets() {
        let (temp, storage) = workspace();
        let notebook = create_notebook(&storage, "工作").expect("notebook");
        let section = create_section(&storage, &notebook.rel_path, "项目").expect("section");
        let page = create_page(&storage, &section.rel_path, Some("导出页")).expect("page");
        let assets = storage.root().join(".sujian/assets").join(&page.id);
        std::fs::create_dir_all(&assets).expect("asset dir");
        std::fs::write(assets.join("图.png"), b"png").expect("asset");
        save_page(
            &storage,
            &page.rel_path,
            &format!("正文\n\n![图](.sujian/assets/{}/图.png)\n", page.id),
        )
        .expect("save");

        let out = temp.path().join("导出");
        std::fs::create_dir(&out).expect("out dir");
        let written =
            export_page(&storage, &page.rel_path, out.to_str().expect("utf8")).expect("export");
        assert_eq!(written.len(), 2);

        let markdown = std::fs::read_to_string(out.join("导出页.md")).expect("read markdown");
        assert!(markdown.contains(&format!("assets/{}/图.png", page.id)));
        assert!(!markdown.contains(".sujian/assets/"));
        assert!(out.join("assets").join(&page.id).join("图.png").is_file());

        // Exporting the same page again keeps the existing files intact.
        let written =
            export_page(&storage, &page.rel_path, out.to_str().expect("utf8")).expect("re-export");
        assert_eq!(written.len(), 2);
        assert!(out.join("导出页 (2).md").is_file());
        assert!(out
            .join("assets")
            .join(&page.id)
            .join("图 (2).png")
            .is_file());
    }

    #[test]
    fn exports_png_to_chosen_path() {
        use base64::Engine;

        let (temp, storage) = workspace();
        let notebook = create_notebook(&storage, "工作").expect("notebook");
        let section = create_section(&storage, &notebook.rel_path, "项目").expect("section");
        let page = create_page(&storage, &section.rel_path, Some("手写页")).expect("page");
        save_page(&storage, &page.rel_path, "正文").expect("save");

        let mut png = vec![0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];
        png.extend_from_slice(b"payload");
        let encoded = base64::engine::general_purpose::STANDARD.encode(&png);
        let target = temp.path().join("手写页");
        let written = export_png(
            &storage,
            &page.rel_path,
            target.to_str().expect("utf8"),
            &encoded,
        )
        .expect("export png");

        assert!(written.ends_with("手写页.png"));
        assert_eq!(std::fs::read(temp.path().join("手写页.png")).expect("read"), png);
        assert!(export_png(&storage, &page.rel_path, target.to_str().expect("utf8"), "not base64").is_err());
        assert!(export_png(&storage, &page.rel_path, target.to_str().expect("utf8"), "aGVsbG8=").is_err());
    }

    #[test]
    fn exports_pdf_to_chosen_path() {
        use base64::Engine;

        let (temp, storage) = workspace();
        let notebook = create_notebook(&storage, "工作").expect("notebook");
        let section = create_section(&storage, &notebook.rel_path, "项目").expect("section");
        let page = create_page(&storage, &section.rel_path, Some("合同")).expect("page");
        save_page(&storage, &page.rel_path, "正文").expect("save");

        let mut pdf = b"%PDF-1.7\n".to_vec();
        pdf.extend_from_slice(b"annotated");
        let encoded = base64::engine::general_purpose::STANDARD.encode(&pdf);
        let target = temp.path().join("合同");
        let written = export_pdf(
            &storage,
            &page.rel_path,
            target.to_str().expect("utf8"),
            &encoded,
        )
        .expect("export pdf");

        assert!(written.ends_with("合同.pdf"));
        assert_eq!(std::fs::read(temp.path().join("合同.pdf")).expect("read"), pdf);
        assert!(export_pdf(&storage, &page.rel_path, target.to_str().expect("utf8"), "not base64").is_err());
        assert!(export_pdf(&storage, &page.rel_path, target.to_str().expect("utf8"), "aGVsbG8=").is_err());
    }

    #[test]
    fn rejects_overwriting_the_imported_pdf_asset() {
        use base64::Engine;

        let (temp, storage) = workspace();
        let notebook = create_notebook(&storage, "工作").expect("notebook");
        let section = create_section(&storage, &notebook.rel_path, "项目").expect("section");
        let page = create_page(&storage, &section.rel_path, Some("合同")).expect("page");
        let source_rel = format!(".sujian/assets/{}/source.pdf", page.id);
        let source_path = storage.resolve(&source_rel).expect("source path");
        std::fs::create_dir_all(source_path.parent().expect("parent")).expect("asset dir");
        let original = b"%PDF-1.7\noriginal".to_vec();
        std::fs::write(&source_path, &original).expect("source bytes");

        let frontmatter = format!(
            "---\nid: {}\ntitle: 合同\ncreated: {}\nupdated: {}\ntags: []\nsujianPdf:\n  asset: assets/{}/source.pdf\n  sha256: original\n  sourceName: 合同.pdf\n  importedAt: {}\n---\n",
            page.id, page.created, page.updated, page.id, page.created
        );
        std::fs::write(
            storage.resolve(&page.rel_path).expect("page path"),
            frontmatter,
        )
        .expect("page frontmatter");

        let mut annotated = b"%PDF-1.7\nannotated".to_vec();
        annotated.extend_from_slice(b"replacement");
        let encoded = base64::engine::general_purpose::STANDARD.encode(&annotated);
        let error = export_pdf(
            &storage,
            &page.rel_path,
            source_path.to_str().expect("utf8"),
            &encoded,
        )
        .expect_err("must refuse overwriting the source PDF");
        assert!(error.to_string().contains("source PDF"));
        assert_eq!(std::fs::read(&source_path).expect("read source"), original);
        let _ = temp;
    }
}
