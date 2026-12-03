# 素笺 sujian

素笺是一款面向 Windows 的本地优先 Markdown 笔记应用。一个文件夹就是一座书房：笔记是普通的 `.md` 文件，脑图、画板和图片放在同一工作区里，断网也能写。

当前版本：**0.2.0**（未代码签名，未启用自动更新）。

## 安装

系统要求：Windows 10 1809+ / Windows 11，x64，已安装或允许安装 WebView2 Runtime。

1. 双击 `素笺_0.2.0_x64-setup.exe`。
2. 安装包默认按当前用户安装，不需要管理员权限，可以在安装向导中修改安装目录。
3. 如果系统缺少 WebView2，安装器会引导下载安装；这一步需要联网。
4. 发布包没有代码签名。Windows SmartScreen 可能提示「Windows 已保护你的电脑」，选择「更多信息」→「仍要运行」即可。
5. 安装完成后从开始菜单或桌面快捷方式启动「素笺」。

卸载会移除程序文件，但不会删除你选择的工作区文件夹和其中的 `.md` 文件。

## 第一次使用

启动后选择「新建工作区」或「打开文件夹」。素笺会在该文件夹中创建隐藏的 `.sujian` 目录，用来保存索引、历史、回收站、日志和附件；正文仍然是工作区里的 Markdown 文件。

- 左侧是笔记本 / 分区 / 页面树，中间是编辑器，右侧是属性与大纲。
- `Ctrl+K` 快速切换页面，`Ctrl+Shift+F` 搜索，`Ctrl+S` 立即保存，`Ctrl+N` 新建页面。
- 在页面右键菜单中可以导出 Markdown 包、HTML，或通过系统打印对话框「另存为 PDF」。
- 默认关闭窗口即退出；可在「设置 → 窗口」中开启「最小化到托盘」。托盘菜单的「退出素笺」会先保存再退出。

## 数据、备份与日志

- 工作区：你选择的普通文件夹，可以直接用资源管理器、Git 或其他编辑器管理。
- 应用配置：`%APPDATA%\com.sujian.desktop\state.json`，只保存最近工作区和窗口偏好。
- 工作区日志：`<工作区>\.sujian\logs\sujian-YYYY-MM-DD.log`，保留 7 天；设置里有「打开日志目录」。
- 工作区备份：「设置 → 备份与恢复」导出 zip，包含笔记、附件、历史与回收站，不包含可重建的 `index.db`。在另一台机器上选择空文件夹恢复即可；恢复前会二次确认，并切换到恢复后的工作区。

## 从源码构建

需要 Node.js 20+、pnpm、Rust stable（MSVC 工具链）与 WebView2。

```bash
pnpm install
pnpm tauri build
```

安装包输出到 `src-tauri/target/release/bundle/nsis/`。开发模式使用 `pnpm tauri dev`。

构建前建议先通过：

```bash
pnpm typecheck
pnpm build
cargo check --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
```

## 已知限制

- 安装包未签名，SmartScreen 会提示；没有自动更新服务器，关于页的「检查更新」暂为禁用状态。
- PDF 通过 WebView 打印对话框生成，最终分页由系统打印引擎决定。
- 当前只支持单页导出 Markdown / HTML / PDF，不支持整本笔记本导出。
- 备份不加密，分享 zip 前请自行检查其中的历史版本与回收站内容。

## 文档

- 产品与存储契约：`docs/PROJECT.md`
- 架构决策：`docs/adr/`
- 路线图：`docs/ROADMAP.md`

## 许可

仓库目前没有 LICENSE 文件，发布包「关于」页中的许可状态显示为「未声明」。

