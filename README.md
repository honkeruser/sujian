<p align="center">
  <img src="app-icon.png" width="88" alt="素笺图标" />
</p>

<h1 align="center">素笺 sujian</h1>

<p align="center">把文件夹变成笔记本的本地 Markdown 应用</p>

<p align="center">
  <a href="README.en.md">English</a> · 简体中文 · <a href="LICENSE">Apache-2.0</a>
</p>

素笺是一款面向 Windows 的本地优先 Markdown 笔记应用。它把普通文件夹变成笔记本：笔记本和分区是目录，每一页都是可以直接用 VS Code、Typora 或其他编辑器打开的 `.md` 文件；脑图、画板、PDF 与手写批注作为附件保存在工作区里，断网也能完整使用。

素笺已经开源，采用 [Apache-2.0](LICENSE) 许可证。当前版本：**1.4.0**（安装包暂未签名，也没有自动更新）。

## 截图

截图使用纸黄主题，内容来自演示工作区。

![素笺主界面](docs/screenshots/main.png)

| 插入菜单：表格、高亮块、图片、脑图与画板 | PDF 阅读与批注 |
| --- | --- |
| <img src="docs/screenshots/insert.png" width="420" alt="插入菜单" /> | <img src="docs/screenshots/pdf.png" width="420" alt="PDF 阅读与批注" /> |

| 页面手写批注 | 脑图编辑器 |
| --- | --- |
| <img src="docs/screenshots/ink.png" width="420" alt="页面手写批注" /> | <img src="docs/screenshots/mindmap.png" width="420" alt="脑图编辑器" /> |

## 特性

- **文件优先**：普通页面的正文只保存为 Markdown；`.sujian/index.db` 只是可重建的索引，删掉后下次启动会自动重建。PDF、脑图、画板和手写批注作为工作区附件保存，不会混进正文。
- **本地优先**：没有账号、云同步和遥测，写作过程不需要网络。所有文件都在你的工作区里，随时可以用其他编辑器打开或备份。
- **PDF 阅读与批注**：导入 PDF 时把它复制到工作区，外部原文件不会被改动。选中文字可以高亮、下划线、删除线或写便签；页面上可以直接手写、画箭头、用荧光笔和橡皮。右侧批注栏按手写、标注、便签筛选，可定位、标记已解决，也能把批注导出或复制为 Markdown 摘要。
- **页面手写批注**：任意 Markdown 页面都能点右上角「手写」进入批注层。钢笔、圆珠笔、铅笔、荧光笔、橡皮、套索、直线、箭头、矩形、椭圆一应俱全，8 种墨色与粗细可调，支持撤销、重做、套索移动和整页清空。手写按页保存在 `.sujian/assets/<pageId>/ink.json`，不改变正文 Markdown，按 `Esc` 回到文本。
- **所见即所得编辑**：基于 TipTap 的 Markdown 编辑器，支持标题、列表、任务、引用、代码块、表格、图片、链接、行内高亮等常用格式。顶栏「插入」菜单提供表格网格、高亮块、图片、脑图和画板；光标在表格内时可以调整整列对齐、单元格背景、行列与合并拆分，也能在源码和预览之间切换。
- **脑图**：自定义 `sujian:mindmap` 块，全屏编辑器支持思维导图、向右逻辑图和向左逻辑图 3 种结构，以及苏简、海洋、森林、暖阳、莓果、午夜、极简 7 套主题。可增删节点、折叠分支、调整颜色与字号，导出 PNG/SVG、转为 Markdown 大纲，或按当前页面的标题生成脑图。
- **画板**：`sujian:draw` 画板块基于 Excalidraw，提供空白、流程图和思维导图三种模板，支持导出 PNG/SVG，以及复制为图片、文本或 Markdown。
- **搜索与快速切换**：SQLite FTS5 全文索引，中文单字即可搜索；`Ctrl+K` 按标题、路径或拼音首字母快速切换页面。
- **大纲、历史与回收站**：H1–H4 大纲、自动历史快照、行级对比与恢复，以及 30 天回收站。
- **导出与备份**：当前页可导出 Markdown 包、独立 HTML，或通过系统打印对话框另存为 PDF；PDF 批注可以单独导出 Markdown 摘要。设置中可以把整个工作区备份为 zip，并从备份恢复。
- **阅读与界面**：标准、宽屏两种页面宽度（宽屏最多 1024 px）；分区栏可以折叠成窄条；专注模式隐藏干扰；素白、墨夜、纸黄、跟随系统四种主题，主色可自定义，字体、字号、行宽、行高、圆角与界面密度均可调整；也可以让关闭窗口时最小化到托盘（默认关闭）。

## 下载与安装

系统要求：Windows 10 1809+ / Windows 11，x64，需要 WebView2 Runtime。

从仓库的 Releases 页面下载：

- `Sujian_1.4.0_x64-setup.exe`：安装版，按当前用户安装，无需管理员权限。
- `Sujian_1.4.0_x64-portable.exe`：便携版，无需安装，双击即可运行。

如果还没有发布 Release，可以按下方「从源码构建」自行打包。

安装包没有代码签名，Windows SmartScreen 可能提示「Windows 已保护你的电脑」。选择「更多信息」→「仍要运行」即可。

卸载只会移除程序文件，不会删除你的工作区文件夹和其中的 `.md` 文件。

## 第一次使用

1. 启动后选择「新建工作区」或「打开文件夹」。首次初始化的空工作区会自动创建一个笔记本、一个分区和一页「未命名」，并直接打开这一页；这些默认内容都可以改名或删除，已有内容的工作区不会额外添加。
2. 素笺会在工作区中创建隐藏的 `.sujian` 目录，用于保存索引、历史、回收站、日志和附件。
3. 顶部左上角切换笔记本；左侧是分区列，中间是页面列表和编辑器，右侧是大纲、属性与历史。
4. 要阅读 PDF，先在页面列表的添加菜单里选择「导入 PDF」；要手写批注，打开任意页面后点右上角的「手写」。
5. 常用快捷键：`Ctrl+K` 快速切换，`Ctrl+Shift+F` 搜索，`Ctrl+S` 立即保存，`Ctrl+N` 新建页面，`F2` 重命名。

工作区结构大致如下：

```text
我的笔记/
├─ .sujian/              # 索引、历史、回收站、附件与日志
│  └─ assets/<pageId>/   # PDF、批注、手写、脑图与画板
├─ 工作/
│  ├─ notebook.json
│  └─ 项目/
│     ├─ section.json
│     └─ 会议纪要.md
└─ 生活/
   └─ notebook.json
```

`.sujian/index.db` 可以安全删除，下次启动会重新扫描工作区并重建索引。正文不会写入数据库。

## 从源码构建

需要：Node.js 20+、pnpm、Rust stable（MSVC 工具链）、Visual Studio Build Tools（含 C++ 桌面开发负载）、WebView2。

仓库地址：<https://gitee.com/hongkerrabbit/sujian>

```bash
git clone https://gitee.com/hongkerrabbit/sujian.git
cd sujian
pnpm install
pnpm tauri dev
```

构建安装包：

```bash
pnpm tauri build
```

输出位于 `src-tauri/target/release/bundle/nsis/`。

提交前建议运行：

```bash
pnpm typecheck
pnpm test
pnpm build
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
```

## 技术栈

- 桌面外壳：Tauri 2
- 前端：React 18、TypeScript、Vite、Tailwind CSS、Zustand
- 编辑器：TipTap 2 / ProseMirror、CodeMirror 6、markdown-it
- PDF：pdfjs-dist
- 手写：perfect-freehand
- 脑图：mind-elixir
- 画板：Excalidraw
- 拖拽：@dnd-kit/core
- 后端：Rust、SQLite（FTS5）

## 项目结构

```text
src/                 React 前端
src-tauri/           Tauri / Rust 后端与存储内核
docs/adr/            架构决策记录
docs/screenshots/    README 截图
public/              静态资源（Excalidraw 字体与语言包等）
tests/               Markdown 往返测试语料
```

## 已知限制

- 目前仅支持 Windows x64。
- 安装包未签名，且没有自动更新服务器。
- PDF 导出通过 WebView 的系统打印对话框完成，最终分页由系统打印引擎决定。
- 加密 PDF 暂不支持批注。PDF 文件在外部被替换后，已有批注可能错位；批注目前只能导出为 Markdown 摘要，暂不支持把批注压平进 PDF。
- 页面手写保存在工作区的 `ink.json` 中，只在素笺内显示，不会写入 Markdown 正文。
- 只支持单页导出，暂不支持整本笔记本导出。
- 备份 zip 不加密，分享前请检查其中的历史版本与回收站内容。
- 项目仍在快速迭代，界面与数据格式可能继续调整。

## 参与贡献

欢迎提交 Issue 和 Pull Request。提交前请：

1. 先搜索已有 Issue，避免重复。
2. 保持改动聚焦，一个 PR 只解决一个问题。
3. 运行上文「提交前建议运行」中的检查。
4. 涉及数据格式或架构的改动，请同时在 `docs/adr/` 中补充决策记录。

## 许可证

本项目采用 [Apache License 2.0](LICENSE) 许可证。

Copyright © 2026 Sujian contributors

## 致谢

素笺建立在许多优秀开源项目之上：Tauri、React、TipTap、ProseMirror、CodeMirror、pdfjs-dist、perfect-freehand、Excalidraw、mind-elixir、SQLite 等。感谢它们的作者与社区。
