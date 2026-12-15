<p align="center">
  <img src="app-icon.png" width="88" alt="Sujian icon" />
</p>

<h1 align="center">Sujian 素笺</h1>

<p align="center">A local-first Markdown notes app that turns a folder into your notebook</p>

<p align="center">
  <a href="README.md">简体中文</a> · English · <a href="LICENSE">Apache-2.0</a>
</p>

Sujian is a local-first Markdown notes app for Windows. It turns an ordinary folder into your notebook: notebooks and sections are folders, every page is a plain `.md` file you can open in VS Code, Typora or any other editor, and mind maps, drawings, PDFs and handwritten annotations live beside them as workspace assets. Everything keeps working offline.

Sujian is open source under the [Apache-2.0 license](LICENSE). Current version: **1.6.1** (unsigned installer, no auto-update yet).

## Screenshots

Taken with the Paper theme on a demo workspace.

![Sujian main window](docs/screenshots/main.png)

| Insert menu: table, callout, image, mind map and drawing | PDF reading and annotation |
| --- | --- |
| <img src="docs/screenshots/insert.png" width="420" alt="Insert menu" /> | <img src="docs/screenshots/pdf.png" width="420" alt="PDF reading and annotation" /> |

| Handwriting on a page | Mind map editor |
| --- | --- |
| <img src="docs/screenshots/ink.png" width="420" alt="Handwriting on a page" /> | <img src="docs/screenshots/mindmap.png" width="420" alt="Mind map editor" /> |

## Features

- **File over app**: ordinary pages are stored only as Markdown. `.sujian/index.db` is a rebuildable index; delete it and Sujian rescans the workspace on the next launch. PDFs, mind maps, drawings and handwriting are stored as workspace assets instead of being mixed into the page text.
- **Local-first**: no account, no cloud sync, no telemetry; writing does not require a network connection. Everything lives in your workspace, ready to open in another editor or back up.
- **PDF reading and annotation**: importing a PDF makes a copy in the workspace and leaves the original outside file untouched. Select text to highlight, underline, strikethrough or attach a note; write on the page with a pen, draw arrows, use a highlighter and erase strokes. The annotation sidebar filters handwriting, markup and notes, locates an annotation, marks it resolved, and exports or copies the annotations as a Markdown summary.
- **Handwriting on pages**: open any Markdown page and click **Handwriting** at the top right to enter the annotation layer. Pen, ballpoint, pencil, highlighter, eraser, lasso, line, arrow, rectangle and ellipse are available, with 8 ink colors and adjustable width. Undo, redo, lasso move and clear-page are supported. Strokes are saved per page in `.sujian/assets/<pageId>/ink.json` without changing the Markdown text; press `Esc` to return to text.
- **WYSIWYG editing**: a TipTap-based Markdown editor with headings, lists, tasks, quotes, code blocks, tables, images, links and inline highlights. The top-bar **Insert** menu offers a table grid, callout block, image, mind map and drawing. Inside a table you can align columns, set cell backgrounds, add or remove rows and columns, and merge or split cells; switch between source and preview at any time.
- **Mind maps**: a custom `sujian:mindmap` block with a full-screen editor. Choose from three structures (mind map, right-facing logic chart, left-facing logic chart) and seven themes (Sujian, Ocean, Forest, Sunset, Berry, Midnight, Mono). Add or delete nodes, collapse branches, change color and font size, export PNG/SVG, convert to a Markdown outline, or generate a map from the page headings.
- **Drawings**: the `sujian:draw` block is built on Excalidraw and offers blank, flowchart and mind-map templates. Export PNG/SVG, or copy the drawing as an image, text or Markdown.
- **Search and quick switch**: SQLite FTS5 full-text search, including single-character Chinese queries; `Ctrl+K` switches pages by title, path or pinyin initials.
- **Outline, history and trash**: H1–H4 outline, automatic snapshots, line-level diff and restore, and a 30-day trash.
- **Export and backup**: export the current page as a Markdown bundle, standalone HTML, or PDF via the system print dialog; PDF annotations can be exported separately as a Markdown summary. Settings can back up the whole workspace as a zip and restore it.
- **Reading and interface**: standard and wide page widths (wide view caps the page at 1024 px); the section rail can collapse to a narrow strip; focus mode hides distractions. Four themes (Plain, Ink, Paper, Follow system), a customizable accent color, and adjustable font, size, line width, line height, corner radius and UI density. Closing the window can minimize to the tray instead (off by default).

## Install

Requires Windows 10 1809+ or Windows 11, x64, and WebView2 Runtime.

Download from the repository Releases page:

- `Sujian_1.6.1_x64-setup.exe`: installer, per-user install, no administrator rights required.
- `Sujian_1.6.1_x64-portable.exe`: portable build, no installation required.

If no release is available yet, build from source as described below.

The installer is not code-signed. If SmartScreen appears, choose **More info** → **Run anyway**.

Uninstalling removes program files but leaves your workspace folder and its `.md` files untouched.

## First run

1. Choose **New workspace** or **Open folder**. A newly initialized empty workspace gets one notebook, one section and one blank page named "未命名", and opens that page directly; all three can be renamed or deleted, and workspaces that already have content are left untouched.
2. Sujian creates a hidden `.sujian` folder for the index, history, trash, logs and assets.
3. Switch notebooks at the top left. The left column lists sections, the center holds the page list and editor, and the right pane shows the outline, properties and history.
4. To read a PDF, choose **Import PDF** from the page list's add menu. To handwrite, open any page and click **Handwriting** at the top right.
5. Shortcuts: `Ctrl+K` quick switch, `Ctrl+Shift+F` search, `Ctrl+S` save now, `Ctrl+N` new page, `F2` rename.

A workspace looks roughly like this:

```text
My notes/
├─ .sujian/              # index, history, trash, assets and logs
│  └─ assets/<pageId>/   # PDFs, annotations, handwriting, mind maps and drawings
├─ Work/
│  ├─ notebook.json
│  └─ Project/
│     ├─ section.json
│     └─ Meeting notes.md
└─ Life/
   └─ notebook.json
```

`.sujian/index.db` can be deleted safely; Sujian rescans the workspace and rebuilds the index on the next launch. Page text is never stored in the database.

## Build from source

Requires Node.js 20+, pnpm, stable Rust with the MSVC toolchain, Visual Studio Build Tools with the Desktop development with C++ workload, and WebView2.

Repository: <https://gitee.com/hongkerrabbit/sujian>

```bash
git clone https://gitee.com/hongkerrabbit/sujian.git
cd sujian
pnpm install
pnpm tauri dev
```

Build the installer:

```bash
pnpm tauri build
```

Output: `src-tauri/target/release/bundle/nsis/`.

Before submitting changes, run:

```bash
pnpm typecheck
pnpm test
pnpm build
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
```

## Tech stack

- Desktop shell: Tauri 2
- Frontend: React 18, TypeScript, Vite, Tailwind CSS, Zustand
- Editor: TipTap 2 / ProseMirror, CodeMirror 6, markdown-it
- PDF: pdfjs-dist
- Handwriting: perfect-freehand
- Mind maps: mind-elixir
- Drawings: Excalidraw
- Drag and drop: @dnd-kit/core
- Backend: Rust, SQLite (FTS5)

## Project layout

```text
src/                React frontend
src-tauri/          Tauri / Rust backend and storage core
docs/adr/           Architecture decision records
docs/screenshots/   README screenshots
public/             Static assets (Excalidraw fonts and locales, etc.)
tests/              Markdown round-trip fixtures
```

## Known limitations

- Windows x64 only.
- The installer is unsigned and there is no update server.
- PDF export uses the WebView print dialog; the system print engine decides pagination.
- Encrypted PDFs cannot be annotated. Annotations may shift if the PDF is replaced outside Sujian; annotations can only be exported as a Markdown summary, not flattened into the PDF.
- Handwriting is stored in `ink.json` and is visible only in Sujian; it is not written into the Markdown text.
- Only single-page export is supported; notebook-level export is not implemented.
- Backup zips are not encrypted. Review history and trash content before sharing one.
- The project is evolving quickly; the UI and data formats may keep changing.

## Contributing

Issues and pull requests are welcome. Before submitting:

1. Search existing issues to avoid duplicates.
2. Keep each pull request focused on one problem.
3. Run the checks listed in **Build from source**.
4. For changes to data formats or architecture, add a decision record under `docs/adr/`.

## License

This project is licensed under the [Apache License 2.0](LICENSE).

Copyright © 2026 Sujian contributors

## Acknowledgements

Sujian is built on many excellent open-source projects, including Tauri, React, TipTap, ProseMirror, CodeMirror, pdfjs-dist, perfect-freehand, Excalidraw, mind-elixir and SQLite. Thanks to their authors and communities.
