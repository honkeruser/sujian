<p align="center">
  <img src="app-icon.png" width="88" alt="Sujian icon" />
</p>

<h1 align="center">Sujian 素笺</h1>

<p align="center">A local-first Markdown notes app for Windows</p>

<p align="center">
  <a href="README.md">简体中文</a> · English
</p>

Sujian turns an ordinary folder into your notebook. Notebooks and sections are folders, every page is a plain Markdown file, and images, mind maps and drawings live beside them. No account, no cloud, no telemetry; writing works offline.

Current version: **0.2.0** (unsigned installer, no auto-update yet).

## Screenshots

![Sujian main window](docs/screenshots/main.png)

| Editor | Appearance |
| --- | --- |
| <img src="docs/screenshots/editor.png" width="420" alt="Editor" /> | <img src="docs/screenshots/appearance.png" width="420" alt="Appearance" /> |

| Mind map block | Drawing block |
| --- | --- |
| <img src="docs/screenshots/mindmap.png" width="420" alt="Mind map block" /> | <img src="docs/screenshots/draw.png" width="420" alt="Drawing block" /> |

## Features

- **File over app**: page content is stored only as Markdown. `index.db` is a rebuildable cache; delete it and Sujian rebuilds the index on the next launch.
- **Local-first**: no account, no cloud sync, no telemetry; writing does not require a network connection.
- **Three-level structure**: notebook → section → page, with create, rename, reorder within a section, move between sections, and trash.
- **WYSIWYG editing**: a TipTap-based Markdown editor with headings, lists, tasks, quotes, code blocks, tables, images, links, highlights and more.
- **Mind maps and drawings**: custom `sujian:mindmap` and `sujian:draw` blocks, loaded on demand and stored as workspace assets.
- **Search and quick switch**: SQLite FTS5 full-text search with single-character Chinese queries; `Ctrl+K` switches pages by title, path or pinyin initials.
- **Outline, history and trash**: H1–H4 outline, automatic snapshots, line-level diff and restore, and a 30-day trash.
- **Export and backup**: export the current page as a Markdown bundle, standalone HTML or PDF via the system print dialog; export and restore the whole workspace as a zip from Settings.
- **Quiet appearance**: four themes (Light, Dark, Paper, Follow system) with adjustable font, size, line width, line height, corner radius and UI density.

## Install

Requires Windows 10 1809+ or Windows 11, x64, and WebView2 Runtime.

Download from the repository Releases page:

- `素笺_0.2.0_x64-setup.exe`: installer, per-user install, no administrator rights required.
- `素笺_0.2.0_x64-portable.exe`: portable build, no installation required.

If no release is available yet, build from source as described below.

The installer is not code-signed. If SmartScreen appears, choose **More info** → **Run anyway**.

Uninstalling removes program files but leaves your workspace folder and its `.md` files untouched.

## First run

1. Choose **New workspace** or **Open folder**.
2. Sujian creates a hidden `.sujian` folder for the index, history, trash, logs and assets.
3. The left pane is the notebook/section/page tree, the center is the editor, and the right pane shows the outline and properties.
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

## Contributing

Issues and pull requests are welcome. Before submitting:

1. Search existing issues to avoid duplicates.
2. Keep each pull request focused on one problem.
3. Run the checks listed in **Build from source**.
4. For changes to data formats or architecture, add a decision record under `docs/adr/`.

## License

This repository does not include a `LICENSE` file yet. Until a license is chosen and added, the content is copyright the author and is not licensed for reuse. If you plan to open source it, add MIT, Apache-2.0 or another suitable license first.

## Acknowledgements

Sujian is built on many excellent open-source projects, including Tauri, React, TipTap, ProseMirror, CodeMirror, Excalidraw, mind-elixir and SQLite. Thanks to their authors and communities.

