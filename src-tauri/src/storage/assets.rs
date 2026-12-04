use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use crate::fsx::{atomic, winpath};
use crate::model::{DrawFile, DrawSaved, InkFile, InkSaved, MindmapFile, MindmapSaved};

use super::error::StorageError;
use super::workspace;
use super::Storage;

const MAX_IMAGE_BYTES: usize = 20 * 1024 * 1024;
const MAX_MINDMAP_BYTES: usize = 8 * 1024 * 1024;
const MAX_MINDMAP_SVG_BYTES: usize = 5 * 1024 * 1024;
const MAX_DRAW_BYTES: usize = 64 * 1024 * 1024;
const MAX_DRAW_SVG_BYTES: usize = 8 * 1024 * 1024;
const MAX_INK_BYTES: usize = 8 * 1024 * 1024;
const MAX_INK_ITEMS: usize = 20_000;
const MAX_TITLE_CHARS: usize = 120;
const ASSET_PREFIX: &str = ".sujian/assets/";

fn requested_extension(ext: &str) -> Option<&'static str> {
    match ext.trim().to_ascii_lowercase().as_str() {
        "png" => Some("png"),
        "jpg" | "jpeg" => Some("jpg"),
        "gif" => Some("gif"),
        "webp" => Some("webp"),
        _ => None,
    }
}

/// Sniffs the image magic bytes so a renamed executable can never be written
/// into the workspace as an image.
fn detect_extension(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) {
        return Some("png");
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some("jpg");
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return Some("gif");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("webp");
    }
    None
}

pub fn save_image(
    storage: &Storage,
    page_id: &str,
    bytes: &[u8],
    ext: &str,
) -> Result<String, StorageError> {
    let _write = storage.write_guard();
    let requested = requested_extension(ext).ok_or_else(|| {
        StorageError::unsupported_format(ext, "only PNG, JPG, GIF and WebP images are supported")
    })?;
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err(StorageError::asset_too_large(ext, MAX_IMAGE_BYTES));
    }
    let detected = detect_extension(bytes).ok_or_else(|| {
        StorageError::unsupported_format(ext, "file content is not a supported image")
    })?;
    let extension = if requested == detected {
        requested
    } else {
        detected
    };

    let page_dir = winpath::sanitize_name(page_id);
    let dir_rel = format!("{ASSET_PREFIX}{page_dir}/images");
    let dir = storage.resolve(&dir_rel)?;
    std::fs::create_dir_all(&dir).map_err(|err| StorageError::io(Some(&dir), &err))?;

    let file_name = format!("{}.{}", ulid::Ulid::new(), extension);
    let rel = format!("{dir_rel}/{file_name}");
    let path = storage.resolve(&rel)?;
    atomic::write_atomic_new(&path, bytes)?;
    Ok(rel)
}

pub fn read_image(storage: &Storage, rel_path: &str) -> Result<Vec<u8>, StorageError> {
    if !rel_path.starts_with(ASSET_PREFIX) {
        return Err(StorageError::invalid_path(rel_path));
    }
    let segments = winpath::rel_segments(rel_path)?;
    if segments.len() < 5 || segments[0] != ".sujian" || segments[1] != "assets" {
        return Err(StorageError::invalid_path(rel_path));
    }
    let extension = Path::new(rel_path)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("");
    if requested_extension(extension).is_none() {
        return Err(StorageError::unsupported_format(
            rel_path,
            "only image assets can be read",
        ));
    }

    let path = storage.resolve(rel_path)?;
    if !path.is_file() {
        return Err(StorageError::asset_not_found(rel_path));
    }
    let metadata = std::fs::metadata(&path).map_err(|err| StorageError::io(Some(&path), &err))?;
    if metadata.len() > MAX_IMAGE_BYTES as u64 {
        return Err(StorageError::asset_too_large(rel_path, MAX_IMAGE_BYTES));
    }
    std::fs::read(&path).map_err(|err| StorageError::io(Some(&path), &err))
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

/// Validates a fence asset path such as
/// `assets/01HX/mindmap-01JY.json` (relative to `.sujian/`).
fn parse_mindmap_file(file: &str) -> Result<(String, String), StorageError> {
    let segments = winpath::rel_segments(file)?;
    if segments.len() != 3 || segments[0] != "assets" {
        return Err(StorageError::invalid_path(file));
    }
    let page_id = segments[1].clone();
    validate_page_id(&page_id)?;
    let name = segments[2].clone();
    let stem = name
        .strip_prefix("mindmap-")
        .and_then(|rest| rest.strip_suffix(".json"));
    let Some(stem) = stem else {
        return Err(StorageError::invalid_path(file));
    };
    if stem.is_empty() || !stem.chars().all(|ch| ch.is_ascii_alphanumeric()) {
        return Err(StorageError::invalid_path(file));
    }
    Ok((page_id, name))
}

fn mindmap_path(storage: &Storage, file: &str) -> Result<PathBuf, StorageError> {
    storage.resolve(&format!(".sujian/{file}"))
}

fn svg_file_for(file: &str) -> Option<String> {
    file.strip_suffix(".json").map(|base| format!("{base}.svg"))
}

fn modified_ms(path: &Path) -> u64 {
    std::fs::metadata(path)
        .and_then(|metadata| metadata.modified())
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis().min(u128::from(u64::MAX)) as u64)
        .unwrap_or(0)
}

fn node_count(data: &serde_json::Value) -> u32 {
    let Some(root) = data.get("nodeData") else {
        return 0;
    };
    let mut stack = vec![root];
    let mut count: u32 = 0;
    while let Some(node) = stack.pop() {
        count = count.saturating_add(1);
        if let Some(children) = node.get("children").and_then(serde_json::Value::as_array) {
            stack.extend(children.iter());
        }
    }
    count
}

fn normalize_title(raw: &str) -> String {
    let mut title = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if title.is_empty() {
        title = "未命名脑图".to_string();
    }
    if title.chars().count() > MAX_TITLE_CHARS {
        title = title.chars().take(MAX_TITLE_CHARS).collect();
    }
    title
}

fn validate_data(data: &serde_json::Value) -> Result<(), StorageError> {
    let valid = data.is_object()
        && data
            .get("nodeData")
            .is_some_and(serde_json::Value::is_object);
    if !valid {
        return Err(StorageError::parse_error(
            "mindmap",
            "mindmap data must contain a nodeData object",
        ));
    }
    Ok(())
}

fn write_thumbnail(storage: &Storage, file: &str, svg: &str) {
    let Some(svg_file) = svg_file_for(file) else {
        return;
    };
    let trimmed = svg.trim_start_matches('\u{feff}').trim_start();
    if trimmed.is_empty()
        || !(trimmed.starts_with("<svg") || trimmed.starts_with("<?xml"))
        || svg.len() > MAX_MINDMAP_SVG_BYTES
    {
        return;
    }
    let Ok(path) = storage.resolve(&format!(".sujian/{svg_file}")) else {
        return;
    };
    let _ = atomic::write_atomic(&path, svg.as_bytes());
}

pub fn save_mindmap(
    storage: &Storage,
    page_id: &str,
    file: &str,
    data: &serde_json::Value,
    title: &str,
    thumbnail_svg: Option<&str>,
) -> Result<MindmapSaved, StorageError> {
    let _write = storage.write_guard();
    validate_page_id(page_id)?;
    validate_data(data)?;
    let title = normalize_title(title);

    let rel = if file.trim().is_empty() {
        format!("assets/{page_id}/mindmap-{}.json", ulid::Ulid::new())
    } else {
        let (file_page, _) = parse_mindmap_file(file)?;
        if file_page != page_id {
            return Err(StorageError::invalid_path(file));
        }
        file.to_string()
    };

    let dir = storage.resolve(&format!(".sujian/assets/{page_id}"))?;
    std::fs::create_dir_all(&dir).map_err(|err| StorageError::io(Some(&dir), &err))?;

    let updated = workspace::now_iso();
    let wrapper = serde_json::json!({
        "version": 1,
        "kind": "mindmap",
        "updated": updated,
        "title": title,
        "data": data,
    });
    let bytes = serde_json::to_vec(&wrapper)
        .map_err(|err| StorageError::parse_error(&rel, err.to_string()))?;
    if bytes.len() > MAX_MINDMAP_BYTES {
        return Err(StorageError::asset_too_large(&rel, MAX_MINDMAP_BYTES));
    }

    let path = mindmap_path(storage, &rel)?;
    atomic::write_atomic(&path, &bytes)?;
    if let Some(svg) = thumbnail_svg {
        write_thumbnail(storage, &rel, svg);
    }

    Ok(MindmapSaved {
        file: rel,
        title,
        updated,
        mtime_ms: modified_ms(&path),
        node_count: node_count(data),
    })
}

pub fn load_mindmap(storage: &Storage, file: &str) -> Result<MindmapFile, StorageError> {
    parse_mindmap_file(file)?;
    let path = mindmap_path(storage, file)?;
    if !path.is_file() {
        return Err(StorageError::asset_not_found(file));
    }
    let metadata = std::fs::metadata(&path).map_err(|err| StorageError::io(Some(&path), &err))?;
    if metadata.len() > MAX_MINDMAP_BYTES as u64 {
        return Err(StorageError::asset_too_large(file, MAX_MINDMAP_BYTES));
    }
    let raw = std::fs::read_to_string(&path).map_err(|err| StorageError::io(Some(&path), &err))?;
    let wrapper: serde_json::Value = serde_json::from_str(&raw)
        .map_err(|err| StorageError::parse_error(file, err.to_string()))?;
    let data = wrapper
        .get("data")
        .cloned()
        .ok_or_else(|| StorageError::parse_error(file, "mindmap file has no data field"))?;
    validate_data(&data)?;
    let title = wrapper
        .get("title")
        .and_then(serde_json::Value::as_str)
        .unwrap_or("")
        .to_string();
    let updated = wrapper
        .get("updated")
        .and_then(serde_json::Value::as_str)
        .map(str::to_string);

    let thumbnail_svg = svg_file_for(file).and_then(|svg_file| {
        let svg_path = storage.resolve(&format!(".sujian/{svg_file}")).ok()?;
        let svg_meta = std::fs::metadata(&svg_path).ok()?;
        if svg_meta.len() > MAX_MINDMAP_SVG_BYTES as u64 {
            return None;
        }
        std::fs::read_to_string(&svg_path).ok()
    });

    Ok(MindmapFile {
        file: file.to_string(),
        title,
        node_count: node_count(&data),
        data,
        updated,
        mtime_ms: modified_ms(&path),
        thumbnail_svg,
    })
}

/// Copies a mindmap (JSON and optional SVG cache) into another page's asset
/// folder so pasted blocks never share mutable state.
pub fn duplicate_mindmap(
    storage: &Storage,
    source_file: &str,
    target_page_id: &str,
) -> Result<String, StorageError> {
    let _write = storage.write_guard();
    parse_mindmap_file(source_file)?;
    validate_page_id(target_page_id)?;
    let source = mindmap_path(storage, source_file)?;
    if !source.is_file() {
        return Err(StorageError::asset_not_found(source_file));
    }
    let metadata =
        std::fs::metadata(&source).map_err(|err| StorageError::io(Some(&source), &err))?;
    if metadata.len() > MAX_MINDMAP_BYTES as u64 {
        return Err(StorageError::asset_too_large(
            source_file,
            MAX_MINDMAP_BYTES,
        ));
    }
    let bytes = std::fs::read(&source).map_err(|err| StorageError::io(Some(&source), &err))?;
    let wrapper: serde_json::Value = serde_json::from_slice(&bytes)
        .map_err(|err| StorageError::parse_error(source_file, err.to_string()))?;
    let data = wrapper
        .get("data")
        .ok_or_else(|| StorageError::parse_error(source_file, "mindmap file has no data field"))?;
    validate_data(data)?;

    let dir = storage.resolve(&format!(".sujian/assets/{target_page_id}"))?;
    std::fs::create_dir_all(&dir).map_err(|err| StorageError::io(Some(&dir), &err))?;
    let target_rel = format!("assets/{target_page_id}/mindmap-{}.json", ulid::Ulid::new());
    let target = mindmap_path(storage, &target_rel)?;
    atomic::write_atomic_new(&target, &bytes)?;

    if let Some(svg_rel) = svg_file_for(source_file) {
        let source_svg = storage.resolve(&format!(".sujian/{svg_rel}"))?;
        if source_svg.is_file() {
            if let Some(target_svg_rel) = svg_file_for(&target_rel) {
                let target_svg = storage.resolve(&format!(".sujian/{target_svg_rel}"))?;
                let _ = std::fs::copy(&source_svg, &target_svg);
            }
        }
    }

    Ok(target_rel)
}

/// Validates a native Excalidraw scene path such as
/// `assets/01HX/draw-01JY.excalidraw` (relative to `.sujian/`).
fn parse_draw_file(file: &str) -> Result<(String, String), StorageError> {
    let segments = winpath::rel_segments(file)?;
    if segments.len() != 3 || segments[0] != "assets" {
        return Err(StorageError::invalid_path(file));
    }
    let page_id = segments[1].clone();
    validate_page_id(&page_id)?;
    let name = segments[2].clone();
    let stem = name
        .strip_prefix("draw-")
        .and_then(|rest| rest.strip_suffix(".excalidraw"));
    let Some(stem) = stem else {
        return Err(StorageError::invalid_path(file));
    };
    if stem.is_empty() || !stem.chars().all(|ch| ch.is_ascii_alphanumeric()) {
        return Err(StorageError::invalid_path(file));
    }
    Ok((page_id, name))
}

fn draw_path(storage: &Storage, file: &str) -> Result<PathBuf, StorageError> {
    storage.resolve(&format!(".sujian/{file}"))
}

fn draw_svg_file_for(file: &str) -> Option<String> {
    file.strip_suffix(".excalidraw")
        .map(|base| format!("{base}.svg"))
}

fn draw_element_count(scene: &serde_json::Value) -> u32 {
    scene
        .get("elements")
        .and_then(serde_json::Value::as_array)
        .map(|elements| {
            let count = elements.len().min(u32::MAX as usize);
            u32::try_from(count).unwrap_or(u32::MAX)
        })
        .unwrap_or(0)
}

fn normalize_draw_title(raw: &str) -> String {
    let mut title = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if title.is_empty() {
        title = "未命名画板".to_string();
    }
    if title.chars().count() > MAX_TITLE_CHARS {
        title = title.chars().take(MAX_TITLE_CHARS).collect();
    }
    title
}

fn validate_draw_scene(scene: &serde_json::Value) -> Result<(), StorageError> {
    let Some(record) = scene.as_object() else {
        return Err(StorageError::parse_error(
            "draw",
            "draw scene must be a JSON object",
        ));
    };
    let Some(elements) = record.get("elements").and_then(serde_json::Value::as_array) else {
        return Err(StorageError::parse_error(
            "draw",
            "draw scene must contain an elements array",
        ));
    };
    if !elements.iter().all(serde_json::Value::is_object) {
        return Err(StorageError::parse_error(
            "draw",
            "every draw element must be an object",
        ));
    }
    if let Some(files) = record.get("files") {
        if !files.is_object() {
            return Err(StorageError::parse_error(
                "draw",
                "draw scene files must be an object",
            ));
        }
    }
    Ok(())
}

/// Keeps only the view state that belongs to the document. Theme, zoom and
/// selection are transient editor state and must not leak into the file.
fn draw_app_state(scene: &serde_json::Value) -> serde_json::Value {
    let mut kept = serde_json::Map::new();
    let Some(app_state) = scene.get("appState").and_then(serde_json::Value::as_object) else {
        return serde_json::Value::Object(kept);
    };
    if let Some(color) = app_state
        .get("viewBackgroundColor")
        .filter(|value| value.is_string())
    {
        kept.insert("viewBackgroundColor".to_string(), color.clone());
    }
    if let Some(grid) = app_state.get("gridSize").filter(|value| value.is_number()) {
        kept.insert("gridSize".to_string(), grid.clone());
    }
    serde_json::Value::Object(kept)
}

fn draw_file_payload(
    scene: &serde_json::Value,
    title: &str,
) -> Result<serde_json::Value, StorageError> {
    validate_draw_scene(scene)?;
    let mut wrapper = serde_json::Map::new();
    wrapper.insert("type".to_string(), serde_json::json!("excalidraw"));
    wrapper.insert("version".to_string(), serde_json::json!(2));
    wrapper.insert("source".to_string(), serde_json::json!("sujian"));
    wrapper.insert(
        "elements".to_string(),
        scene
            .get("elements")
            .cloned()
            .unwrap_or_else(|| serde_json::Value::Array(Vec::new())),
    );
    wrapper.insert("appState".to_string(), draw_app_state(scene));
    wrapper.insert(
        "files".to_string(),
        scene
            .get("files")
            .filter(|value| value.is_object())
            .cloned()
            .unwrap_or_else(|| serde_json::json!({})),
    );
    wrapper.insert("title".to_string(), serde_json::json!(title));
    Ok(serde_json::Value::Object(wrapper))
}

fn write_draw_thumbnail(storage: &Storage, file: &str, svg: &str) {
    let Some(svg_file) = draw_svg_file_for(file) else {
        return;
    };
    let trimmed = svg.trim_start_matches('﻿').trim_start();
    if trimmed.is_empty()
        || !(trimmed.starts_with("<svg") || trimmed.starts_with("<?xml"))
        || svg.len() > MAX_DRAW_SVG_BYTES
    {
        return;
    }
    let Ok(path) = storage.resolve(&format!(".sujian/{svg_file}")) else {
        return;
    };
    let _ = atomic::write_atomic(&path, svg.as_bytes());
}

pub fn save_draw(
    storage: &Storage,
    page_id: &str,
    file: &str,
    scene: &serde_json::Value,
    title: &str,
    thumbnail_svg: Option<&str>,
) -> Result<DrawSaved, StorageError> {
    let _write = storage.write_guard();
    validate_page_id(page_id)?;
    validate_draw_scene(scene)?;
    let title = normalize_draw_title(title);

    let rel = if file.trim().is_empty() {
        format!("assets/{page_id}/draw-{}.excalidraw", ulid::Ulid::new())
    } else {
        let (file_page, _) = parse_draw_file(file)?;
        if file_page != page_id {
            return Err(StorageError::invalid_path(file));
        }
        file.to_string()
    };

    let dir = storage.resolve(&format!(".sujian/assets/{page_id}"))?;
    std::fs::create_dir_all(&dir).map_err(|err| StorageError::io(Some(&dir), &err))?;

    let updated = workspace::now_iso();
    let mut wrapper = draw_file_payload(scene, &title)?;
    if let Some(record) = wrapper.as_object_mut() {
        record.insert("updated".to_string(), serde_json::json!(updated));
    }
    let bytes = serde_json::to_vec(&wrapper)
        .map_err(|err| StorageError::parse_error(&rel, err.to_string()))?;
    if bytes.len() > MAX_DRAW_BYTES {
        return Err(StorageError::asset_too_large(&rel, MAX_DRAW_BYTES));
    }

    let path = draw_path(storage, &rel)?;
    atomic::write_atomic(&path, &bytes)?;
    if let Some(svg) = thumbnail_svg {
        write_draw_thumbnail(storage, &rel, svg);
    }

    Ok(DrawSaved {
        file: rel,
        title,
        updated,
        mtime_ms: modified_ms(&path),
        element_count: draw_element_count(scene),
    })
}

pub fn load_draw(storage: &Storage, file: &str) -> Result<DrawFile, StorageError> {
    parse_draw_file(file)?;
    let path = draw_path(storage, file)?;
    if !path.is_file() {
        return Err(StorageError::asset_not_found(file));
    }
    let metadata = std::fs::metadata(&path).map_err(|err| StorageError::io(Some(&path), &err))?;
    if metadata.len() > MAX_DRAW_BYTES as u64 {
        return Err(StorageError::asset_too_large(file, MAX_DRAW_BYTES));
    }
    let raw = std::fs::read_to_string(&path).map_err(|err| StorageError::io(Some(&path), &err))?;
    let scene: serde_json::Value = serde_json::from_str(&raw)
        .map_err(|err| StorageError::parse_error(file, err.to_string()))?;
    validate_draw_scene(&scene)?;
    let title = scene
        .get("title")
        .and_then(serde_json::Value::as_str)
        .unwrap_or("")
        .to_string();
    let updated = scene
        .get("updated")
        .and_then(serde_json::Value::as_str)
        .map(str::to_string);

    let thumbnail_svg = draw_svg_file_for(file).and_then(|svg_file| {
        let svg_path = storage.resolve(&format!(".sujian/{svg_file}")).ok()?;
        let svg_meta = std::fs::metadata(&svg_path).ok()?;
        if svg_meta.len() > MAX_DRAW_SVG_BYTES as u64 {
            return None;
        }
        std::fs::read_to_string(&svg_path).ok()
    });

    Ok(DrawFile {
        file: file.to_string(),
        title,
        element_count: draw_element_count(&scene),
        scene,
        updated,
        mtime_ms: modified_ms(&path),
        thumbnail_svg,
    })
}

fn ink_rel_path(page_id: &str) -> String {
    format!(".sujian/assets/{page_id}/ink.json")
}

/// 墨迹批注按页面保存为一份独立的 JSON 文档，与 Markdown 正文解耦：
/// 正文可以随便重写，手写层仍然留在同一个页面 id 下。
pub fn save_ink(
    storage: &Storage,
    page_id: &str,
    document: &serde_json::Value,
) -> Result<InkSaved, StorageError> {
    let _write = storage.write_guard();
    validate_page_id(page_id)?;
    let Some(record) = document.as_object() else {
        return Err(StorageError::parse_error(
            "ink",
            "ink document must be an object",
        ));
    };
    let Some(items) = record.get("items").and_then(serde_json::Value::as_array) else {
        return Err(StorageError::parse_error(
            "ink",
            "ink document must contain an items array",
        ));
    };
    if items.len() > MAX_INK_ITEMS {
        return Err(StorageError::asset_too_large("ink", MAX_INK_BYTES));
    }

    let rel = ink_rel_path(page_id);
    let dir = storage.resolve(&format!(".sujian/assets/{page_id}"))?;
    std::fs::create_dir_all(&dir).map_err(|err| StorageError::io(Some(&dir), &err))?;

    let updated = workspace::now_iso();
    let mut wrapper = record.clone();
    wrapper.insert("version".to_string(), serde_json::json!(1));
    wrapper.insert("pageId".to_string(), serde_json::json!(page_id));
    wrapper.insert("updated".to_string(), serde_json::json!(updated));
    let bytes = serde_json::to_vec(&serde_json::Value::Object(wrapper))
        .map_err(|err| StorageError::parse_error(&rel, err.to_string()))?;
    if bytes.len() > MAX_INK_BYTES {
        return Err(StorageError::asset_too_large(&rel, MAX_INK_BYTES));
    }

    let path = storage.resolve(&rel)?;
    atomic::write_atomic(&path, &bytes)?;

    Ok(InkSaved {
        file: rel,
        page_id: page_id.to_string(),
        updated,
        mtime_ms: modified_ms(&path),
        item_count: items.len() as u32,
    })
}

/// 页面还没有手写内容时返回 Ok(None)，前端据此显示空白层，而不是报错。
pub fn load_ink(storage: &Storage, page_id: &str) -> Result<Option<InkFile>, StorageError> {
    validate_page_id(page_id)?;
    let rel = ink_rel_path(page_id);
    let path = storage.resolve(&rel)?;
    if !path.is_file() {
        return Ok(None);
    }
    let metadata = std::fs::metadata(&path).map_err(|err| StorageError::io(Some(&path), &err))?;
    if metadata.len() > MAX_INK_BYTES as u64 {
        return Err(StorageError::asset_too_large(&rel, MAX_INK_BYTES));
    }
    let raw = std::fs::read_to_string(&path).map_err(|err| StorageError::io(Some(&path), &err))?;
    let data: serde_json::Value = serde_json::from_str(&raw)
        .map_err(|err| StorageError::parse_error(&rel, err.to_string()))?;
    let item_count = data
        .get("items")
        .and_then(serde_json::Value::as_array)
        .map(|items| items.len() as u32)
        .unwrap_or(0);
    let updated = data
        .get("updated")
        .and_then(serde_json::Value::as_str)
        .map(str::to_string);

    Ok(Some(InkFile {
        file: rel,
        page_id: page_id.to_string(),
        data,
        updated,
        mtime_ms: modified_ms(&path),
        item_count,
    }))
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use tempfile::TempDir;

    use super::{
        detect_extension, duplicate_mindmap, load_draw, load_ink, load_mindmap, save_draw, save_ink,
        save_mindmap,
    };
    use crate::storage::Storage;

    fn workspace() -> (TempDir, Storage) {
        let temp = TempDir::new().expect("temp dir");
        let root = temp.path().join("我的笔记");
        std::fs::create_dir_all(root.join(".sujian/assets")).expect("assets");
        std::fs::create_dir_all(root.join(".sujian/history")).expect("history");
        std::fs::create_dir_all(root.join(".sujian/trash")).expect("trash");
        let storage = Storage::open(root).expect("open storage");
        (temp, storage)
    }

    #[test]
    fn detects_supported_magic_numbers() {
        assert_eq!(
            detect_extension(&[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0]),
            Some("png")
        );
        assert_eq!(detect_extension(&[0xFF, 0xD8, 0xFF, 0x00]), Some("jpg"));
        assert_eq!(detect_extension(b"GIF89a...."), Some("gif"));
        assert_eq!(detect_extension(b"RIFF0000WEBP"), Some("webp"));
        assert_eq!(detect_extension(b"not an image"), None);
    }

    #[test]
    fn saves_loads_and_duplicates_mindmaps() {
        let (_temp, storage) = workspace();
        let data = json!({
            "nodeData": {
                "id": "root",
                "topic": "中心主题",
                "children": [
                    { "id": "child-1", "topic": "子节点", "children": [] }
                ]
            }
        });

        let saved = save_mindmap(
            &storage,
            "01HX",
            "",
            &data,
            "  测试   脑图  ",
            Some("<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>"),
        )
        .expect("save mindmap");
        assert_eq!(saved.title, "测试 脑图");
        assert!(saved.file.starts_with("assets/01HX/mindmap-"));
        assert!(saved.file.ends_with(".json"));
        assert_eq!(saved.node_count, 2);

        let loaded = load_mindmap(&storage, &saved.file).expect("load mindmap");
        assert_eq!(loaded.data, data);
        assert_eq!(loaded.title, "测试 脑图");
        assert_eq!(loaded.node_count, 2);
        assert!(loaded.updated.is_some());
        assert_eq!(
            loaded.thumbnail_svg.as_deref(),
            Some("<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>")
        );

        let copied = duplicate_mindmap(&storage, &saved.file, "02HY").expect("duplicate");
        assert!(copied.starts_with("assets/02HY/mindmap-"));
        assert_ne!(copied, saved.file);
        let copied_file = load_mindmap(&storage, &copied).expect("load copy");
        assert_eq!(copied_file.data, data);

        let source_svg = storage
            .root()
            .join(".sujian")
            .join(saved.file.replace(".json", ".svg"));
        let copied_svg = storage
            .root()
            .join(".sujian")
            .join(copied.replace(".json", ".svg"));
        assert!(source_svg.is_file());
        assert!(copied_svg.is_file());
    }

    #[test]
    fn rejects_escaped_mindmap_paths() {
        let (_temp, storage) = workspace();
        let data = json!({ "nodeData": { "id": "root", "topic": "中心" } });
        let error = save_mindmap(
            &storage,
            "01HX",
            "assets/../../evil/mindmap-abc.json",
            &data,
            "脑图",
            None,
        )
        .expect_err("path must be rejected");
        assert_eq!(error.code, crate::storage::error::ErrorCode::InvalidPath);
    }

    #[test]
    fn saves_and_loads_draw_scenes() {
        let (_temp, storage) = workspace();
        let scene = json!({
            "type": "excalidraw",
            "version": 2,
            "source": "sujian",
            "elements": [
                { "id": "rect-a", "type": "rectangle" },
                { "id": "rect-b", "type": "rectangle" },
                { "id": "arrow-1", "type": "arrow" }
            ],
            "appState": {
                "viewBackgroundColor": "#ffffff",
                "gridSize": 20,
                "scrollX": 123,
                "zoom": { "value": 2 }
            },
            "files": {}
        });

        let saved = save_draw(
            &storage,
            "01HX",
            "",
            &scene,
            "  流程   画板  ",
            Some("<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>"),
        )
        .expect("save draw");
        assert_eq!(saved.title, "流程 画板");
        assert!(saved.file.starts_with("assets/01HX/draw-"));
        assert!(saved.file.ends_with(".excalidraw"));
        assert_eq!(saved.element_count, 3);

        let loaded = load_draw(&storage, &saved.file).expect("load draw");
        assert_eq!(loaded.element_count, 3);
        assert_eq!(loaded.title, "流程 画板");
        assert!(loaded.updated.is_some());
        let app_state = loaded.scene.get("appState").expect("app state");
        assert_eq!(app_state.get("gridSize"), Some(&json!(20)));
        assert!(app_state.get("scrollX").is_none());
        assert_eq!(
            loaded.thumbnail_svg.as_deref(),
            Some("<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>")
        );
    }

    #[test]
    fn rejects_escaped_draw_paths() {
        let (_temp, storage) = workspace();
        let scene = json!({ "elements": [] });
        let error = save_draw(
            &storage,
            "01HX",
            "assets/../../evil/draw-abc.excalidraw",
            &scene,
            "画板",
            None,
        )
        .expect_err("path must be rejected");
        assert_eq!(error.code, crate::storage::error::ErrorCode::InvalidPath);
    }

    #[test]
    fn saves_and_loads_ink_documents() {
        let (_temp, storage) = workspace();
        let document = json!({
            "version": 1,
            "items": [
                {
                    "id": "stroke-a",
                    "type": "stroke",
                    "tool": "pen",
                    "color": "blue",
                    "size": 3,
                    "points": [[12.5, 20.25, 0.6], [40.0, 44.0, 0.8]]
                },
                {
                    "id": "shape-a",
                    "type": "shape",
                    "shape": "arrow",
                    "color": "red",
                    "size": 2,
                    "x1": 1,
                    "y1": 2,
                    "x2": 30,
                    "y2": 40
                }
            ]
        });

        let saved = save_ink(&storage, "01HX", &document).expect("save ink");
        assert_eq!(saved.file, ".sujian/assets/01HX/ink.json");
        assert_eq!(saved.item_count, 2);
        assert_eq!(saved.page_id, "01HX");

        let loaded = load_ink(&storage, "01HX").expect("load ink").expect("present");
        assert_eq!(loaded.item_count, 2);
        assert_eq!(loaded.data["items"], document["items"]);
        assert_eq!(loaded.data["pageId"], json!("01HX"));
        assert!(loaded.updated.is_some());

        assert!(load_ink(&storage, "01HY").expect("missing is fine").is_none());
    }

    #[test]
    fn rejects_invalid_ink_documents() {
        let (_temp, storage) = workspace();
        let error = save_ink(&storage, "01HX", &json!({ "version": 1 })).expect_err("missing items");
        assert_eq!(error.code, crate::storage::error::ErrorCode::ParseError);

        let escaped = save_ink(&storage, "../evil", &json!({ "items": [] }))
            .expect_err("escaped page id");
        assert_eq!(escaped.code, crate::storage::error::ErrorCode::InvalidPath);
    }
}
