import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { getSchema } from "@tiptap/core";
import { describe, expect, it } from "vitest";

import { createEditorExtensions } from "../src/editor/extensions";
import { createMarkdownCodec } from "../src/editor/markdown-codec";

const schema = getSchema(createEditorExtensions());
const codec = createMarkdownCodec(schema);
const fixtureDir = join(process.cwd(), "tests", "fixtures");

function normalizeMarkdown(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\n+$/, "");
}

describe("Markdown roundtrip", () => {
  const files = readdirSync(fixtureDir)
    .filter((name) => name.endsWith(".md"))
    .sort();

  it("finds all fixtures", () => {
    expect(files.length).toBeGreaterThanOrEqual(20);
  });

  for (const file of files) {
    it("keeps semantics for " + file, () => {
      const source = normalizeMarkdown(
        readFileSync(join(fixtureDir, file), "utf8"),
      );
      const first = codec.parse(source);
      const output = codec.serialize(first);
      const second = codec.parse(output);
      expect(second.toJSON()).toEqual(first.toJSON());
      expect(codec.serialize(second)).toBe(output);
    });
  }
});

describe("custom Markdown syntax", () => {
  it("reads task lists and strips markers", () => {
    const doc = codec.parse("- [ ] 未完成\n- [x] 已完成");
    const json = JSON.stringify(doc.toJSON());
    expect(json).toContain('"type":"taskList"');
    expect(json).toContain('"checked":false');
    expect(json).toContain('"checked":true');
    expect(json).not.toContain("[ ] 未完成");
  });

  it("keeps highlight colors and image width", () => {
    const doc = codec.parse(
      "==黄== =={red}红==\n\n![示例|320](.sujian/assets/a/images/b.png)",
    );
    const json = JSON.stringify(doc.toJSON());
    expect(json).toContain('"color":"yellow"');
    expect(json).toContain('"color":"red"');
    expect(json).toContain('"width":320');
    expect(json).toContain('"alt":"示例"');
  });

  it("keeps mixed inline marks in order", () => {
    const source = "**粗体** 和 ==高亮==，还有 `行内代码`。";
    const doc = codec.parse(source);
    const json = JSON.stringify(doc.toJSON());
    expect(json).toContain('"type":"bold"}],"text":"粗体"');
    expect(json).toContain('"type":"highlight","attrs":{"color":"yellow"}}],"text":"高亮"');
    expect(json).toContain('"type":"code"}],"text":"行内代码"');
    expect(codec.serialize(doc)).toBe(source);
  });

  it("reads sujian mindmap and draw fences", () => {
    const doc = codec.parse(
      '~~~sujian:mindmap\n{"file":"assets/01HX/mindmap-01HX01.json","title":"大纲"}\n~~~',
    );
    const json = JSON.stringify(doc.toJSON());
    expect(json).toContain('"type":"mindmapBlock"');
    expect(json).toContain('"file":"assets/01HX/mindmap-01HX01.json"');
    expect(json).toContain('"title":"大纲"');
    expect(json).not.toContain('"kind"');

    const draw = codec.parse(
      '~~~sujian:draw\n{"file":"assets/01HX/draw-01HX01.excalidraw","title":"草图"}\n~~~',
    );
    const drawJson = JSON.stringify(draw.toJSON());
    expect(drawJson).toContain('"type":"drawBlock"');
    expect(drawJson).toContain('"file":"assets/01HX/draw-01HX01.excalidraw"');
    expect(codec.serialize(draw)).toContain("```sujian:draw");
    expect(codec.parse(codec.serialize(draw)).toJSON()).toEqual(draw.toJSON());
  });

  it("degrades malformed or unknown sujian fences to code blocks", () => {
    const malformed = JSON.stringify(
      codec.parse("~~~sujian:mindmap\n{not json\n~~~").toJSON(),
    );
    expect(malformed).toContain('"type":"codeBlock"');

    const unknown = JSON.stringify(
      codec.parse("~~~sujian:unknown\n{\"file\":\"x\"}\n~~~").toJSON(),
    );
    expect(unknown).toContain('"type":"codeBlock"');

    const wrongCase = JSON.stringify(
      codec.parse(
        '~~~Sujian:mindmap\n{"file":"assets/01HX/mindmap-01HX01.json"}\n~~~',
      ).toJSON(),
    );
    expect(wrongCase).toContain('"type":"codeBlock"');
  });

  it("keeps unknown sujian keys and sorts them after title", () => {
    const source =
      '~~~sujian:mindmap\n{"title":"大纲","zeta":1,"file":"assets/01HX/mindmap-01HX01.json","alpha":"a"}\n~~~';
    const doc = codec.parse(source);
    const output = codec.serialize(doc);
    expect(output).toContain(
      '{"file":"assets/01HX/mindmap-01HX01.json","title":"大纲","alpha":"a","zeta":1}',
    );
    expect(codec.parse(output).toJSON()).toEqual(doc.toJSON());
  });

  it("reads aligned tables", () => {
    const doc = codec.parse(
      "| 左 | 中 | 右 |\n| :--- | :---: | ---: |\n| a | b | c |",
    );
    const json = JSON.stringify(doc.toJSON());
    expect(json).toContain('"align":"left"');
    expect(json).toContain('"align":"center"');
    expect(json).toContain('"align":"right"');
  });

  it("reads and writes highlight blocks", () => {
    const source =
      "> [!TIP]\n> 先写下第一版，再慢慢修改。\n\n高亮块之后的段落。";
    const doc = codec.parse(source);
    expect(JSON.stringify(doc.toJSON())).toContain('"type":"highlightBlock"');
    expect(codec.serialize(doc)).toBe(source);
    expect(codec.parse(codec.serialize(doc)).toJSON()).toEqual(doc.toJSON());
  });

  it("keeps ordinary blockquotes unchanged", () => {
    const source = "> 普通引用。\n\n> [!TIP]\n> 高亮内容。";
    const doc = codec.parse(source);
    const json = JSON.stringify(doc.toJSON());
    expect(json).toContain('"type":"blockquote"');
    expect(json).toContain('"type":"highlightBlock"');
    expect(codec.serialize(doc)).toBe(source);
  });

  it("roundtrips an empty highlight block", () => {
    const source = "> [!TIP]\n>\n\n之后的段落。";
    const doc = codec.parse(source);
    expect(JSON.stringify(doc.toJSON())).toContain('"type":"highlightBlock"');
    const output = codec.serialize(doc);
    expect(codec.parse(output).toJSON()).toEqual(doc.toJSON());
  });

  it("keeps inline marks inside highlight blocks", () => {
    const source = "> [!TIP]\n> **重要** 的内容，见 [链接](https://example.com)。";
    const doc = codec.parse(source);
    const json = JSON.stringify(doc.toJSON());
    expect(json).toContain('"type":"bold"');
    expect(json).toContain('"type":"link"');
    expect(codec.serialize(doc)).toBe(source);
  });

  it("keeps table cell backgrounds", () => {
    const source =
      "| {bg:gray}名称 | 状态 |\n| --- | --- |\n| {bg:yellow}编辑器 | 完成 |";
    const doc = codec.parse(source);
    const json = JSON.stringify(doc.toJSON());
    expect(json).toContain('"background":"gray"');
    expect(json).toContain('"background":"yellow"');
    expect(codec.serialize(doc)).toContain("{bg:gray} 名称");
    expect(codec.parse(codec.serialize(doc)).toJSON()).toEqual(doc.toJSON());
  });
});
