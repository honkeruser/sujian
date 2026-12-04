<p align="center">
  <img src="app-icon.png" width="88" alt="Sujian icon" />
</p>

<h1 align="center">Sujian 素笺</h1>

<p align="center">A local-first Markdown notes app that turns a folder into your notebook</p>

<p align="center">
  <a href="README.md">简体中文</a> · English · <a href="LICENSE">Apache-2.0</a>
</p>

Sujian is a local-first Markdown notes app for Windows. It turns an ordinary folder into your notebook: notebooks and sections are folders, every page is a plain `.md` file you can open in VS Code, Typora or any other editor, and mind maps, drawings and images live beside them as workspace assets. Everything keeps working offline.

Sujian is open source under the [Apache-2.0 license](LICENSE). Current version: **1.0.0** (unsigned installer, no auto-update yet).

## Screenshots

![Sujian main window](docs/screenshots/main.png)

| Editor and formatting toolbar | Appearance |
| --- | --- |
| <img src="docs/screenshots/editor.png" width="420" alt="Editor and formatting toolbar" /> | <img src="docs/screenshots/appearance.png" width="420" alt="Appearance" /> |

| Mind map block | Drawing block |
| --- | --- |
| <img src="docs/screenshots/mindmap.png" width="420" alt="Mind map block" /> | <img src="docs/screenshots/draw.png" width="420" alt="Drawing block" /> |

## Features

- **File over app**: page content is stored only as Markdown. `.sujian/index.db` is a rebuildable cache; delete it and Sujian rebuilds the index on the next launch.
- **Local-first**: no account, no cloud sync, no telemetry; writing does not require a network connection.
- **Notebooks, sections and pages**: switch notebooks from the top bar, browse sections on the left, and work with the page list and editor in the center. Create, rename, reorder within a section, move between sections, and restore from trash.
- **WYSIWYG editing**: a TipTap-based Markdown editor with headings, lists, tasks, quotes, code blocks, tables, images, links and highlights. The top bar provides paragraph styles, bold, italic, strikethrough, inline code, lists and other quick formatting actions.
- **Mind maps and drawings**: custom `sujian:mindmap` and `sujian:draw` blocks, loaded on demand and stored as workspace assets.
- **Search and quick switch**: SQLite FTS5 full-text search with single-character Chinese queries; `Ctrl+K` switches pages by title, path or pinyin initials.
- **Outline, history and trash**: H1–H4 outline, automatic snapshots, line-level diff and restore, and a 30-day trash.
- **Export and backup**: export the current page as a Markdown bundle, standalone HTML or PDF via the system print dialog; export and restore the whole workspace as a zip from Settings.
- **Focus and appearance**: a focus mode that hides distractions, four themes (Plain, Ink, Paper, Follow system), and adjustable font, size, line width, line height, corner radius and UI density.

## Install

Requires Windows 10 1809+ or Windows 11, x64, and WebView2 Runtime.

Download from the repository Releases page:

- `Sujian_1.0.0_x64-setup.exe`: installer, per-user install, no administrator rights required.
- `Sujian_1.0.0_x64-portable.exe`: portable build, no installation required.

If no release is available yet, build from source as described below.

The installer is not code-signed. If SmartScreen appears, choose **More info** → **Run anyway**.

Uninstalling removes program files but leaves your workspace folder and its `.md` files untouched.

## First run

1. Choose **New workspace** or **Open folder**.
2. Sujian creates a hidden `.sujian` folder for the index, history, trash, logs and assets.
3. Switch notebooks at the top left. The left column lists sections, the center holds the page list and editor, and the right pane shows the outline, properties and history.
4. Shortcuts: `Ctrl+K` quick switch, `Ctrl+Shift+F` search, `Ctrl+S` save now, `Ctrl+N` new page, `F2` rename.

A workspace looks roughly like this:

```text
My notes/
├─ .sujian/              # index, history, trash, assets and logs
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
- Mind maps: mind-elixir
- Drawings: Excalidraw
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

Sujian is built on many excellent open-source projects, including Tauri, React, TipTap, ProseMirror, CodeMirror, Excalidraw, mind-elixir and SQLite. Thanks to their authors and communities.
