# Sujian 素笺

Sujian is a local-first Markdown notes app for Windows. A workspace is just a folder: notes are plain `.md` files, and images, mind maps and drawings live beside them. No account, no network calls while writing.

Current version: **0.2.0** (unsigned, no auto-update).

## Install

Requires Windows 10 1809+ or Windows 11, x64, and WebView2 Runtime.

1. Run `素笺_0.2.0_x64-setup.exe`.
2. The installer installs for the current user by default, needs no administrator rights, and lets you choose the install folder.
3. If WebView2 is missing, the installer offers to download it; that step needs a network connection.
4. The build is not code-signed. If SmartScreen appears, choose "More info" → "Run anyway".
5. Launch "素笺" from the Start menu or the desktop shortcut.

Uninstalling removes program files but leaves your workspace folder and its `.md` files untouched.

## First run

Choose "New workspace" or "Open folder". Sujian creates a hidden `.sujian` folder for the index, history, trash, logs and attachments; note bodies stay as Markdown files in the workspace.

- `Ctrl+K` quick switch, `Ctrl+Shift+F` search, `Ctrl+S` save now, `Ctrl+N` new page.
- The page context menu exports Markdown, a standalone HTML file, or PDF through the system print dialog ("Save as PDF").
- Closing the window exits after flushing unsaved edits. Enable "Minimize to tray" in Settings → Window if you prefer the tray; the tray "Quit" command flushes and exits.

## Data, backup and logs

- Workspace: the folder you choose; manage it with Explorer, Git or any editor.
- App state: `%APPDATA%\com.sujian.desktop\state.json` (recent workspaces and window preferences only).
- Workspace logs: `<workspace>\.sujian\logs\sujian-YYYY-MM-DD.log`, kept for 7 days.
- Backup: Settings → Backup & Restore writes a zip with notes, assets, history and trash, excluding the rebuildable `index.db`. Restore into an empty folder on another machine; Sujian asks for confirmation and then switches to the restored workspace.

## Build from source

Requires Node.js 20+, pnpm, stable Rust with the MSVC toolchain, and WebView2.

```bash
pnpm install
pnpm tauri build
```

The installer is written to `src-tauri/target/release/bundle/nsis/`. For development use `pnpm tauri dev`.

Before building, run:

```bash
pnpm typecheck
pnpm build
cargo check --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
```

## Known limitations

- The installer is unsigned (SmartScreen warning) and there is no update server; "Check for updates" is disabled.
- PDF export uses the WebView print dialog and the system print engine decides pagination.
- Only single-page export is supported; notebook-level export is not implemented.
- Backups are not encrypted. Review history and trash content before sharing a zip.

## Documentation

- Product and storage contract: `docs/PROJECT.md`
- Architecture decisions: `docs/adr/`
- Roadmap: `docs/ROADMAP.md`

## License

There is no LICENSE file in this repository yet; the About page shows the license as "undeclared".

