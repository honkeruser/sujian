use indexmap::IndexMap;
use serde::{Deserialize, Serialize};

/// Page metadata stored as YAML frontmatter.
///
/// Field order matches PROJECT.md 5.6: id, title, created, updated, tags, then
/// any unknown keys in their original order.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Frontmatter {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub created: String,
    #[serde(default)]
    pub updated: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(flatten)]
    pub extra: IndexMap<String, serde_yaml_ng::Value>,
}

impl Default for Frontmatter {
    fn default() -> Self {
        Self {
            id: String::new(),
            title: String::new(),
            created: String::new(),
            updated: String::new(),
            tags: Vec::new(),
            extra: IndexMap::new(),
        }
    }
}

#[derive(Debug, Clone)]
pub struct Document {
    pub frontmatter: Option<Frontmatter>,
    pub body: String,
}

/// Splits a page file into YAML frontmatter and body.
///
/// A file without a leading "---" line is a bare page: the whole normalized
/// text is the body. CRLF input is normalized to LF.
pub fn parse_document(text: &str) -> Result<Document, String> {
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    if !normalized.starts_with("---\n") {
        return Ok(Document {
            frontmatter: None,
            body: normalized,
        });
    }

    let rest = &normalized[4..];
    let mut consumed = 0usize;
    let mut delimiter = None;
    for line in rest.split_inclusive('\n') {
        let trimmed = line.trim_end_matches('\n').trim_end_matches(' ');
        if trimmed == "---" {
            delimiter = Some((consumed, consumed + line.len()));
            break;
        }
        consumed += line.len();
    }

    let Some((yaml_end, body_start)) = delimiter else {
        return Ok(Document {
            frontmatter: None,
            body: normalized,
        });
    };

    let yaml = &rest[..yaml_end];
    let frontmatter = if yaml.trim().is_empty() {
        Frontmatter::default()
    } else {
        serde_yaml_ng::from_str::<Frontmatter>(yaml)
            .map_err(|err| format!("invalid frontmatter: {err}"))?
    };

    let tail = &rest[body_start..];
    let body = tail.strip_prefix('\n').unwrap_or(tail).to_string();

    Ok(Document {
        frontmatter: Some(frontmatter),
        body,
    })
}

/// Serializes a page, keeping exactly one blank line between frontmatter and body.
pub fn render_document(frontmatter: &Frontmatter, body: &str) -> Result<String, String> {
    let yaml = serde_yaml_ng::to_string(frontmatter)
        .map_err(|err| format!("failed to serialize frontmatter: {err}"))?;
    let yaml = yaml.trim_end_matches('\n');
    let body = body.replace("\r\n", "\n");
    let body = body.trim_end_matches('\n');

    if body.is_empty() {
        Ok(format!("---\n{yaml}\n---\n"))
    } else {
        Ok(format!("---\n{yaml}\n---\n\n{body}\n"))
    }
}

fn strip_links_and_images(line: &str) -> String {
    let chars: Vec<char> = line.chars().collect();
    let mut out = String::with_capacity(line.len());
    let mut index = 0usize;
    while index < chars.len() {
        let is_image = chars[index] == '!' && chars.get(index + 1) == Some(&'[');
        let is_link = chars[index] == '[';
        if is_image || is_link {
            let open = if is_image { index + 1 } else { index };
            let mut depth = 0usize;
            let mut close = None;
            for (offset, ch) in chars.iter().enumerate().skip(open) {
                match ch {
                    '[' => depth += 1,
                    ']' => {
                        depth -= 1;
                        if depth == 0 {
                            close = Some(offset);
                            break;
                        }
                    }
                    _ => {}
                }
            }
            if let Some(close) = close {
                let followed_by_url = chars.get(close + 1) == Some(&'(');
                if followed_by_url {
                    let mut url_depth = 0usize;
                    for (offset, ch) in chars.iter().enumerate().skip(close + 1) {
                        match ch {
                            '(' => url_depth += 1,
                            ')' => {
                                url_depth -= 1;
                                if url_depth == 0 {
                                    out.extend(&chars[open + 1..close]);
                                    index = offset + 1;
                                    break;
                                }
                            }
                            _ => {}
                        }
                    }
                    if index > close {
                        continue;
                    }
                }
            }
        }
        out.push(chars[index]);
        index += 1;
    }
    out
}

fn strip_list_marker(line: &str) -> String {
    let trimmed = line.trim_start();
    if let Some(rest) = trimmed.strip_prefix('>') {
        return strip_list_marker(rest);
    }
    for marker in ["- ", "* ", "+ "] {
        if let Some(rest) = trimmed.strip_prefix(marker) {
            return rest.to_string();
        }
    }
    let digits: String = trimmed.chars().take_while(char::is_ascii_digit).collect();
    if !digits.is_empty() {
        let rest = &trimmed[digits.len()..];
        if let Some(rest) = rest.strip_prefix(". ").or_else(|| rest.strip_prefix(") ")) {
            return rest.to_string();
        }
    }
    trimmed.to_string()
}

fn fence_info(line: &str) -> Option<&str> {
    let trimmed = line.trim_start();
    let rest = trimmed
        .strip_prefix("\u{60}\u{60}\u{60}")
        .or_else(|| trimmed.strip_prefix("~~~"))?;
    Some(rest.trim())
}

fn is_sujian_block(info: &str) -> bool {
    info == "sujian:mindmap" || info == "sujian:draw"
}

fn push_searchable(out: &mut String, text: &str) {
    if text.trim().is_empty() {
        return;
    }
    if !out.is_empty() {
        out.push(' ');
    }
    out.push_str(text);
}

/// Extracts searchable text from Markdown without changing the source.
///
/// Code fence markers are dropped but code content is kept; custom `sujian:`
/// blocks index only their title so the JSON path never pollutes search. Links
/// keep their label; table pipes become spaces. The result is only used for the
/// index.
pub fn plain_text(markdown: &str) -> String {
    let mut out = String::new();
    let mut in_fence = false;
    let mut in_sujian = false;
    let mut sujian_body = String::new();
    for line in markdown.lines() {
        let trimmed = line.trim_start();
        if let Some(info) = fence_info(trimmed) {
            if in_fence {
                if in_sujian {
                    if let Ok(value) = serde_json::from_str::<serde_json::Value>(&sujian_body) {
                        if let Some(title) = value.get("title").and_then(serde_json::Value::as_str)
                        {
                            push_searchable(&mut out, title);
                        }
                    }
                }
                in_fence = false;
                in_sujian = false;
                sujian_body.clear();
            } else if is_sujian_block(info) {
                in_fence = true;
                in_sujian = true;
                sujian_body.clear();
            } else {
                in_fence = true;
            }
            continue;
        }
        if in_fence && in_sujian {
            if !sujian_body.is_empty() {
                sujian_body.push('\n');
            }
            sujian_body.push_str(line);
            continue;
        }
        let content = if in_fence {
            line.to_string()
        } else {
            let without_marker = strip_list_marker(trimmed);
            let without_heading = without_marker.trim_start_matches('#').trim_start();
            strip_links_and_images(without_heading)
        };
        let cleaned: String = content
            .chars()
            .map(|ch| match ch {
                '*' | '_' | '~' | '=' | '|' | '[' | ']' => ' ',
                '#' => ' ',
                other => other,
            })
            .collect();
        push_searchable(&mut out, &cleaned);
    }

    let mut collapsed = String::with_capacity(out.len());
    let mut previous_space = false;
    for ch in out.chars() {
        if ch.is_whitespace() {
            if !previous_space {
                collapsed.push(' ');
            }
            previous_space = true;
        } else {
            collapsed.push(ch);
            previous_space = false;
        }
    }
    collapsed.trim().chars().take(200_000).collect()
}

#[cfg(test)]
mod tests {
    use indexmap::IndexMap;

    use super::{parse_document, plain_text, render_document, Frontmatter};

    fn sample() -> Frontmatter {
        Frontmatter {
            id: "01JBXQ8Z3K4M5N6P7Q8R9S0T1V".to_string(),
            title: "需求评审".to_string(),
            created: "2026-12-01T15:47:03.512+08:00".to_string(),
            updated: "2026-12-01T16:02:11.004+08:00".to_string(),
            tags: vec!["工作".to_string(), "重要".to_string()],
            extra: IndexMap::new(),
        }
    }

    #[test]
    fn round_trips_frontmatter_and_body() {
        let rendered = render_document(&sample(), "第一行\n第二行\n").expect("render");
        assert!(rendered.starts_with("---\nid: "));
        assert!(rendered.contains("\n---\n\n第一行\n第二行\n"));

        let parsed = parse_document(&rendered).expect("parse");
        let frontmatter = parsed.frontmatter.expect("frontmatter");
        assert_eq!(frontmatter.id, sample().id);
        assert_eq!(frontmatter.title, "需求评审");
        assert_eq!(frontmatter.tags, vec!["工作", "重要"]);
        assert_eq!(parsed.body, "第一行\n第二行\n");
    }

    #[test]
    fn preserves_unknown_frontmatter_keys() {
        let text =
            "---\nid: X\ntitle: T\ncreated: C\nupdated: U\ntags: []\ncssclass: wide\n---\n\nbody\n";
        let parsed = parse_document(text).expect("parse");
        let frontmatter = parsed.frontmatter.expect("frontmatter");
        assert_eq!(
            frontmatter.extra.get("cssclass"),
            Some(&serde_yaml_ng::Value::String("wide".to_string()))
        );
        let rendered = render_document(&frontmatter, &parsed.body).expect("render");
        assert!(rendered.contains("cssclass: wide"));
        assert!(rendered.find("tags:").expect("tags") < rendered.find("cssclass:").expect("css"));
    }

    #[test]
    fn treats_text_without_frontmatter_as_body() {
        let parsed = parse_document("裸页正文\r\n第二行\r\n").expect("parse");
        assert!(parsed.frontmatter.is_none());
        assert_eq!(parsed.body, "裸页正文\n第二行\n");
    }

    #[test]
    fn rejects_broken_yaml() {
        let error = parse_document("---\ntitle: [unclosed\n---\nbody").expect_err("broken yaml");
        assert!(error.contains("frontmatter"));
    }

    #[test]
    fn renders_empty_body_without_extra_blank_line() {
        let rendered = render_document(&sample(), "").expect("render");
        assert!(rendered.ends_with("---\n"));
        let parsed = parse_document(&rendered).expect("parse");
        assert_eq!(parsed.body, "");
    }

    #[test]
    fn extracts_plain_text_for_search() {
        let fence = "\u{60}\u{60}\u{60}";
        let markdown = format!(
            "# 项目计划\n\n- 第一项 **重点**\n- 见 [文档](https://example.com)\n\n> 引用文字\n\n{fence}rust\nfn main() {{}}\n{fence}\n\n| 姓名 | 部门 |\n| --- | --- |"
        );
        let text = plain_text(&markdown);
        assert!(text.contains("项目计划"));
        assert!(text.contains("第一项"));
        assert!(text.contains("重点"));
        assert!(!text.contains("https://example.com"));
        assert!(text.contains("文档"));
        assert!(text.contains("引用文字"));
        assert!(text.contains("fn main"));
        assert!(text.contains("姓名"));
        assert!(!text.contains("|"));
    }

    #[test]
    fn indexes_only_the_title_of_sujian_blocks() {
        let fence = "\u{60}\u{60}\u{60}";
        let markdown = format!(
            "前文\n\n{fence}sujian:mindmap\n{{\"file\":\"assets/01HX/mindmap-01JY.json\",\"title\":\"产品结构\"}}\n{fence}\n\n后文"
        );
        let text = plain_text(&markdown);
        assert!(text.contains("前文"));
        assert!(text.contains("产品结构"));
        assert!(text.contains("后文"));
        assert!(!text.contains("mindmap-01JY"));
        assert!(!text.contains("assets/01HX"));
    }
}
