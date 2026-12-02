# 素笺 sujian · 项目说明（PROJECT）

> 版本 v0.1 草案 ｜ 更新 2026-12-01
> 本文件是唯一的实现契约。代码与本文件冲突时，以本文件为准；确需偏离，先改本文件，并在 docs/adr/ 留一条记录。

## 0. 阅读方式

- 动手写代码前先读第 5 章「数据存储模型」。任何绕过 storage 层直接拼路径、直接写文件的实现都视为缺陷。
- 第 4.4 节的 IPC 契约是前后端唯一接口；新增命令必须先补本文件。
- 第 8 章的性能预算是验收项，不是建议。
- 里程碑拆分见 docs/ROADMAP.md，一次只做一个。

## 1. 产品定位

### 1.1 一句话

素笺是一个 Windows 本地优先的 Markdown 笔记应用：打开一个文件夹，笔记本、分区、页面就是目录和 .md 文件；不登录、不联网也能完整记录。

### 1.2 要解决的现状

- 国产笔记软件太臃肿：安装包大、启动慢，登录、云同步、会员、AI 入口挤占界面，导出与迁移困难，笔记事实上被锁在厂商格式里。
- 开源笔记入门太高：能力靠插件拼装，需要理解仓库、双链、查询语法，配置成本高于记录本身。
- 目标用户真正的诉求只有四条：打开就能写、数据在自己硬盘上、东西不丢、几年后还能用别的编辑器打开。

素笺的取舍：不做平台，不追生态，只做「单人、单机、重度记录」这件事，并把这件事做到开箱即用。

### 1.3 目标用户

- 画像：学生、工程师、写作者、研究者；每天记录 3–10 条，单个工作区累计 500–5000 页。
- 设备：一台 Windows 10/11 主力机，SSD，8–16GB 内存，全程离线可用。
- 行为：长期键盘操作，习惯 Ctrl+N / Ctrl+K / F2；在意搜索速度、层级结构、历史版本和回收站。
- 反向画像：需要手机随手记、多设备同步、团队共享的人，不是 v0.1 的用户。

### 1.4 设计原则

1. 文件优先（File over App）：磁盘上的 .md 是唯一事实源，数据库只是缓存，应用可以卸载，笔记必须留下。
2. 可逆：删除进回收站，覆盖留历史版本，索引可重建；没有「不可撤销」的日常操作。
3. 快：键盘路径优先，冷启动到可输入小于 2 秒，输入不卡。
4. 安静：无登录、无引导弹窗、无更新强推、无遥测、无网络请求。
5. 克制：v0.1 只实现第 2 章清单内的功能，其余一律不做。

### 1.5 非目标

- 不做云服务、账号体系、多端同步。
- 不做团队协作、评论、分享链接。
- 不做插件系统与主题市场。
- 不做 AI 摘要、AI 问答、AI 写作。
- 不做移动端与网页版。
- 不做多语言界面（v0.1 只有简体中文）。

### 1.6 v0.1 成功判据

- 用户可以在一个工作区内连续记录 30 天，不需要外部工具补位。
- 强制结束进程后，最近一次成功保存的内容完整可读，不出现半截文件。
- 删除 index.db 后重启，应用自动重建索引，导航与搜索恢复，无需用户干预。
- 卸载素笺后，工作区目录可直接用 VS Code、Typora 等编辑器打开，正文与图片可读。

## 2. 功能范围

### 2.1 v0.1 功能清单

| 编号 | 功能 | v0.1 行为 | 验收要点 |
| --- | --- | --- | --- |
| F01 | 工作区选择 | 启动时选择文件夹；支持新建、最近 5 个；工作区内生成 .sujian/ | 重启后自动打开上次工作区；空目录可初始化 |
| F02 | 三级结构 | 笔记本 → 分区 → 页；新建、重命名、上移/下移、移动页、删除 | 目录与元数据一致；重命名保持 pageId |
| F03 | Markdown 富文本编辑 | TipTap 所见即所得，保存为 GFM 子集 Markdown | 往返序列化幂等；中文输入法不断字 |
| F04 | 冒泡菜单 | 选中文本浮出：加粗、斜体、删除线、高亮、行内代码、链接、清除格式 | 键盘可达；不遮挡选区 |
| F05 | 斜杠菜单 | 空段落输入 / 插入块 | 支持标题、列表、任务、引用、代码块、表格、分割线、图片、脑图、画板 |
| F06 | 行内格式 | 高亮 ==、加粗、斜体、删除线、链接、行内代码 | 与序列化规则一一对应 |
| F07 | 块级元素 | H1–H6、有序/无序/任务列表、引用、代码块、表格、分割线、图片 | 表格仅 GFM 管道表格；代码块可切换语言 |
| F08 | 脑图块 | sujian:mindmap fence + mind-elixir 编辑，内容存 assets | 懒加载；文件缺失时占位不丢 fence |
| F09 | 画板块 | sujian:draw fence + Excalidraw 编辑，内容存 assets | 懒加载；保存后重开一致 |
| F10 | 全文搜索 | 标题、正文、标签；中文 1 字起可搜 | 500 页工作区 200ms 内出结果 |
| F11 | 大纲 | 右侧大纲列出 H1–H4，点击跳转，滚动高亮 | 与编辑器标题实时同步，可折叠 |
| F12 | 主题切换 | 素白 / 墨夜 / 纸黄 / 跟随系统，按工作区记忆 | 切换无白闪；重启保留 |
| F13 | 自动保存 | 停止输入 800ms 或最多 5s 落盘；Ctrl+S 立即保存 | 杀进程不丢已保存内容 |
| F14 | 历史版本 | 内容变化且距上次快照 ≥ 5 分钟时自动留档，也可手动创建；可查看、对比、恢复 | 恢复前先备份当前版本；每页最多 50 份、保留 30 天 |
| F15 | 回收站 | 删除进 .sujian/trash；可恢复、彻底删除、清空 | 恢复到原路径；冲突自动加 (2) |
| F16 | 导出 | 当前页导出为 Markdown 包（.md + assets/）、独立 HTML，或经系统打印对话框另存为 PDF | 导出物脱离素笺仍可读，图片可显示；PDF 排版复用编辑器正文 |
| F17 | 快速切换 | Ctrl+K，最近访问 + 最近修改，按标题/路径/拼音首字母匹配 | 全键盘操作，Esc 关闭 |
| F18 | 快捷键 | F2、Ctrl+N、Ctrl+S、Ctrl+K 等 | 见 6.1，应用内一致 |
| F19 | 标签 | frontmatter 中 tags 编辑；搜索按标签过滤 | 去重、去空白、上限 32 个 |
| F20 | 图片 | 粘贴或拖入图片，落入 assets，正文引用 | 单张 ≤ 20MB；仅 png/jpg/jpeg/gif/webp |
| F21 | 启动恢复 | 恢复上次工作区、页签、展开状态、滚动位置 | 二次启动还原 |
| F22 | 外部修改检测 | 窗口获焦或保存时对比 mtime，提示重新加载 | 绝不静默覆盖磁盘更新 |
| F23 | 错误提示 | 统一 StorageError 文案，可复制详情 | 不出现英文堆栈给用户 |

### 2.2 明确不做

| 不做的事 | 原因 |
| --- | --- |
| 协同编辑、共享工作区 | 与本地优先冲突，v0.1 无服务端 |
| 账号、云同步 | 不做基础设施，避免数据出境与合规成本 |
| 插件市场、脚本 API | 生态是长期投入，v0.1 不背这个包袱 |
| AI 功能 | 非核心路径，且需要网络与成本 |
| 移动端、网页版 | Windows 桌面单点突破 |
| 多语言 | 只发简体中文，代码层预留文案表但不接 i18n 框架 |
| Word 导出 | 排版引擎成本高，Markdown 包与 HTML 已满足迁移需求 |
| Markdown 源码模式 | v0.1 只有所见即所得，避免双模式同步问题 |
| 跨分区拖拽、笔记本/分区拖拽排序 | 页面列表支持同一分区内拖拽排序；跨分区移动继续用「移动到分区…」，避免误操作 |
| 多窗口、多工作区并存 | 单实例单工作区，避免写入竞争 |
| 双链、反链、关系图 | 需要引用索引与链接语法，超出 v0.1 |
| 数学公式、脚注、Mermaid、HTML 内嵌 | 编辑器与导出链路复杂，先保证核心 Markdown |
| 标签层级、数据库视图 | 标签只做扁平字符串 |
| 本地加密、密码锁 | Windows 自身磁盘加密足够，密码锁带来找回风险 |

### 2.3 功能边界细则

- 页只能存在于分区内。在笔记本上执行「新建页」时，自动创建名为「未分区」的分区再建页。
- 排序以 notebook.json / section.json 的 order 与页面文件名的自然序为基线；页面列表允许在同一分区内拖拽调整顺序，跨分区移动通过「移动到分区…」完成。
- 搜索输入 1 个字符起即可走 FTS；中文按单字建立索引，不扫描工作区文件（见 5.10.5）。
- 当前页可导出 Markdown 包、独立 HTML 或经系统打印另存 PDF；不支持整本笔记本导出。脑图与画板在 Markdown 包中随原始 assets 文件导出，fence 保持不变。
- 关闭窗口时若仍有未保存内容，先尝试保存；保存失败才阻断关闭并提示。

## 3. 技术栈与版本

### 3.1 运行时与工具链

| 项目 | 选型 | 版本约束 |
| --- | --- | --- |
| 操作系统 | Windows 10 1809+ / Windows 11 | x64 |
| WebView | WebView2 Runtime | 系统自带或安装包引导 |
| Node | Node.js LTS | 20.x |
| 包管理 | pnpm | 9.x，提交 pnpm-lock.yaml |
| Rust | stable + MSVC toolchain | 1.79 及以上，提交 Cargo.lock |
| 构建 | Vite + Tauri CLI | 见 3.2 |
| 语言 | TypeScript（strict）+ Rust | 无 JavaScript 源文件 |

### 3.2 前端依赖（已批准）

| 包 | 版本 | 用途 |
| --- | --- | --- |
| react / react-dom | 18.3.1 | UI 运行时，不上 19 |
| @tauri-apps/api | 2.1.x | invoke、事件、窗口 |
| @tauri-apps/plugin-dialog | 2.0.x | 选择/新建工作区文件夹 |
| @tiptap/react、@tiptap/core、@tiptap/pm、@tiptap/starter-kit | 2.11.x | 编辑器内核 |
| @tiptap/extension-highlight | 2.11.x | ==高亮== |
| @tiptap/extension-link | 2.11.x | 链接 |
| @tiptap/extension-image | 2.11.x | 图片节点 |
| @tiptap/extension-table、table-row、table-cell、table-header | 2.11.x | GFM 表格 |
| @tiptap/extension-task-list、task-item | 2.11.x | 任务列表 |
| @tiptap/extension-placeholder | 2.11.x | 空文档提示 |
| @tiptap/extension-code-block-lowlight | 2.11.x | 代码块高亮 |
| lowlight | 3.3.x | 代码语法高亮，只注册白名单语言 |
| markdown-it | 14.1.x | Markdown → token，供解析器使用 |
| prosemirror-markdown | 1.13.x | 自定义 schema 的 Markdown 解析/序列化 |
| diff | 7.0.0 | 历史版本行级差异计算，不自行实现 diff 算法 |
| @codemirror/state、view、commands、language | 6.x | 代码块编辑与 Tab 缩进 |
| @excalidraw/excalidraw | 0.17.6 | 画板块，仅动态加载 |
| mind-elixir | 4.5.2 | 脑图块，仅动态加载（实际锁定版本见 ADR 0002） |
| zustand | 5.0.x | 前端状态 |
| @radix-ui/react-dialog、dropdown-menu、context-menu、tooltip、popover、scroll-area | 最新 minor | 无样式可访问组件 |
| clsx、tailwind-merge | 2.1.x、2.5.x | className 合并 |
| lucide-react | 0.468.x | 图标 |
| tiny-pinyin | 1.3.2 | 快速切换的拼音首字母匹配；运行时用 Pinyin.isSupported() 守卫 |

开发依赖：typescript 5.6.x、vite 5.4.x、@vitejs/plugin-react 4.3.x、@tauri-apps/cli 2.1.x、tailwindcss 3.4.x、postcss 8.4.x、autoprefixer 10.4.x、@types/react 18.3.x、@types/react-dom 18.3.x、@types/diff 7.0.x、eslint 9.x、typescript-eslint 8.x、prettier 3.4.x、vitest 2.1.x。
不使用 Tailwind 4（配置模型不同）、React 19、Excalidraw 0.18+（需要更高 React 版本）。

### 3.3 Rust 依赖（已批准）

| crate | 版本 | 用途 |
| --- | --- | --- |
| tauri | 2.1（tray-icon） | 应用框架与系统托盘 |
| tauri-build | 2.0 | 构建脚本 |
| tauri-plugin-dialog | 2.0 | 文件夹选择 |
| tauri-plugin-single-instance | 2.2 | 单实例，第二实例聚焦已有窗口 |
| tauri-plugin-log | 2.2.3 | 应用级日志，附加工作区文件日志 |
| tauri-plugin-updater | 2.3.1 | 仅预留更新插件与配置，不接更新服务器 |
| serde / serde_json | 1.0 | 序列化 |
| serde_yaml_ng | 0.10 | frontmatter 读写，保留未知字段 |
| indexmap | 2.6（serde） | 保持 frontmatter 键顺序 |
| ulid | 1.1（serde） | 页面与资源 ID |
| chrono | 0.4（serde、clock） | 带时区时间戳 |
| rusqlite | 0.32（bundled） | SQLite 与 FTS5 |
| walkdir | 2.5 | 目录遍历 |
| thiserror | 2.0 | StorageError |
| sha2 | 0.10 | 内容哈希，去重与冲突判断 |
| log | 0.4 | 日志门面，供工作区日志包装器写入 |
| zip | 2.4（default-features = false，deflate） | 工作区备份与恢复；锁 2.6.1，避免需要 Rust 1.89 的 9.x |
| windows-sys | 0.59（Win32_Storage_FileSystem、Win32_Foundation） | MoveFileExW 原子替换 |
| tempfile | 3（dev） | 存储层单测 |

### 3.4 版本锁定与新增依赖

- package.json 写精确版本，不用 ^ 或 ~；pnpm-lock.yaml 与 Cargo.lock 必须提交。
- 不在 3.2 / 3.3 表中的依赖一律视为未批准，引入前必须得到项目所有者确认，并先更新本文件。
- 升级 major 或跨 minor 需要单独里程碑，不与功能混做。

### 3.5 已知集成风险（在对应里程碑验证并固化）

- Excalidraw 固定使用 0.17.6（React 18 兼容的预构建 UMD 包）。Vite 需 define `process.env.IS_PREACT` 与 `process.env.NODE_ENV`；运行时在动态 import 前设置 `window.EXCALIDRAW_ASSET_PATH = "./excalidraw-assets/"`，字体、locale 与 vendor chunk 从 `public/excalidraw-assets/` 加载。接入细节与分包验收见 docs/adr/0003-draw-block.md。
- FTS5 unicode61 不切分连续汉字。索引与查询都通过 segment_cjk 在汉字间插入空格，使 1 字起可命中；摘要需 compact_snippet 去空格后展示。细节见 ADR 0004。
- Windows 长路径与保留字必须走 5.16 的统一实现，不允许各模块各写一份。
- TipTap 与中文输入法的 composition 期间不能触发保存或重建文档，否则会断字。
- 单实例插件只在打包后生效，开发模式用锁文件避免双开写坏索引。

## 4. 目录结构与进程边界

### 4.1 仓库结构

```
sujian/
├─ docs/
│  ├─ PROJECT.md
│  ├─ ROADMAP.md
│  └─ adr/                     # 偏离契约时记录
├─ src/                        # React 前端
│  ├─ main.tsx                 # 入口，只做挂载与启动打点
│  ├─ App.tsx                  # 根布局与路由状态
│  ├─ app/                     # 启动流程、窗口事件、全局快捷键
│  ├─ components/              # 通用组件：按钮、对话框、图标栏、页签、列表、提示
│  ├─ editor/                  # TipTap 编辑器、扩展、Markdown 解析/序列化
│  ├─ blocks/                  # 自定义块：mindmap、draw、image、code
│  ├─ features/                # workspace、tree、search、outline、history、trash、export、command-palette、settings
│  ├─ stores/                  # Zustand 切片
│  ├─ lib/                     # ipc、errors、paths、perf、format
│  ├─ locales/zh-CN.ts         # 全部 UI 文案
│  ├─ styles/                  # Tailwind 入口与设计变量
│  └─ types/                   # 跨组件共享类型
├─ src-tauri/
│  ├─ src/
│  │  ├─ main.rs
│  │  ├─ lib.rs                # Builder、插件注册、命令注册
│  │  ├─ commands/             # IPC 薄层：参数校验 + 调 storage
│  │  ├─ model/                # serde 结构体，camelCase 输出
│  │  ├─ fsx/                  # 原子写、Windows 路径、文件名清洗
│  │  └─ storage/              # 存储核心，不依赖 tauri
│  │     ├─ mod.rs             # Storage 门面与锁
│  │     ├─ error.rs           # StorageError
│  │     ├─ workspace.rs       # workspace.json、最近工作区、设置
│  │     ├─ tree.rs            # 笔记本/分区/页的目录操作
│  │     ├─ page.rs            # 读写页、保存管线
│  │     ├─ frontmatter.rs     # YAML 解析与写回
│  │     ├─ assets.rs          # 图片、脑图、画板文件
│  │     ├─ history.rs
│  │     ├─ trash.rs
│  │     ├─ index.rs           # index.db、FTS5、重建
│  │     └─ export.rs
│  ├─ capabilities/default.json
│  ├─ tauri.conf.json
│  ├─ Cargo.toml
│  └─ build.rs
├─ package.json
├─ pnpm-lock.yaml
├─ tsconfig.json
├─ vite.config.ts
├─ tailwind.config.ts
├─ postcss.config.js
└─ index.html
```

### 4.2 前端分层

- 页面组件 → feature hook → store → lib/ipc → Rust 命令。组件不得直接 import @tauri-apps/api 或插件包。
- src/lib/ipc 是唯一允许出现 invoke 的地方；每个命令一个包装函数，输入输出使用 src/lib/ipc/types.ts 中的类型。
- 正文与 TipTap 实例不进入全局 store。store 只保存：当前页 relPath、脏标记、保存状态、页签、导航与 UI 状态。
- 编辑器内容只在保存时序列化，避免每次击键触发 React 渲染。
- 二进制图片通过 IPC 取字节后生成 Blob URL，按 relPath + mtime 缓存，卸载时 revoke；不使用 asset 协议。

### 4.3 Rust 分层

- commands 层只做：反序列化、参数合法性检查、调用 storage、把错误转成 StorageError。不得拼路径。
- storage 层接收工作区根路径参数，不依赖 tauri 类型，可用 tempfile 独立单测。
- 所有文件操作经 fsx：路径清洗、长路径包装、原子写、保留字检查。
- 同一进程内 Storage 由 AppState 持有，内部 Mutex 串行化写操作；读操作可并发。

### 4.4 IPC 契约

约定：命令名 snake_case；参数与返回值 camelCase；失败时 reject 一个 StorageError 对象（code、message、path）；路径一律使用工作区相对 POSIX 路径。

| 命令 | 入参 | 返回 | 说明 |
| --- | --- | --- | --- |
| app_state_get | 无 | recentWorkspaces, lastWorkspace | 启动读取 |
| workspace_open | path | WorkspaceInfo | 校验并打开，失败不改变当前工作区 |
| workspace_create | path, name | WorkspaceInfo | 初始化 .sujian 与 workspace.json |
| workspace_recent_remove | path | 无 | 从最近列表移除 |
| workspace_settings_update | patch | WorkspaceSettings | 主题、字号等 |
| tree_read | 无 | NotebookNode[] | 直接读磁盘，不依赖 index.db |
| notebook_create | name, icon | NodeRef | 建目录与 notebook.json |
| section_create | notebookRelPath, name, icon | NodeRef | 建目录与 section.json |
| page_create | sectionRelPath, title | PageMeta | 建 .md 与 frontmatter |
| node_rename | relPath, kind, newName | NodeRef | kind = notebook/section/page |
| node_update | relPath, kind, icon, order | NodeRef | 图标与排序 |
| node_reorder | relPath, kind, direction | NodeRef | up/down，重排后顺序写回 |
| node_delete | relPath, kind | TrashEntry | 移入回收站 |
| page_move | relPath, targetSectionRelPath | PageMeta | 同名冲突自动加 (2) |
| page_read | relPath | PageMeta, body | body 不含 frontmatter |
| page_save | relPath, body, baseMtimeMs, force | PageMeta, versionCreated | 冲突时返回 CONFLICT_EXTERNAL_CHANGE；force 仅覆盖时传 true |
| page_tags_update | relPath, tags | PageMeta | 去重、去空白、每项 32 字、最多 32 个 |
| index_rebuild | 无 | pageCount | 全量重建，期间阻塞写；进度通过 index-status 事件推送 |
| index_status | 无 | IndexStatusView | state = ready / rebuilding / unavailable，含 done、total、pageCount |
| index_tags | 无 | string[] | 返回索引内的去重标签；索引未就绪时返回空数组 |
| search | query, limit, offset, filters | hits, total, mode | filters 为对象：notebook、section、tag、titleOnly；mode = fts / title |
| history_list | pageId | HistoryEntry[] | 按时间倒序，含字数、字符数与文件大小 |
| history_read | pageId, versionId | HistoryPreview | 只读预览，返回 title 与 body |
| history_snapshot_create | relPath | HistoryEntry \| null | 手动快照；内容未变返回 null |
| history_restore | relPath, versionId | PageMeta | 恢复前自动快照当前版本 |
| trash_list | 无 | TrashEntry[] | 读 meta.json |
| trash_restore | entryId | relPath | 目标冲突时加 (2) |
| trash_purge | entryId | 无 | 不可逆 |
| trash_empty | 无 | 无 | 不可逆 |
| image_save | pageId, bytes, ext | relPath | 校验类型与大小 |
| image_read | relPath | 二进制 | 用 tauri::ipc::Response 返回 |
| mindmap_save | pageId, file, data, title, thumbnailSvg | file, title, updated, mtimeMs, nodeCount | file 为空则新建；thumbnailSvg 非空时写同 stem 的 .svg 缓存 |
| mindmap_load | file | file, title, data, updated, mtimeMs, nodeCount, thumbnailSvg | file 相对 .sujian/；缩略图缺失时为 null |
| mindmap_duplicate | sourceFile, targetPageId | file | 深拷贝 JSON 与 SVG 缓存到目标页 assets；跨页粘贴使用 |
| draw_save | pageId, file, scene, title, thumbnailSvg | file, title, updated, mtimeMs, elementCount | file 为空则新建；scene 为原生 Excalidraw JSON；thumbnailSvg 非空时写同 stem 的 .svg 缓存 |
| draw_load | file | file, title, scene, updated, mtimeMs, elementCount, thumbnailSvg | file 相对 .sujian/；文件缺失返回 ASSET_NOT_FOUND；缩略图缺失时为 null |
| export_page | relPath, destDir | files | Markdown 包 |
| export_notebook | notebookRelPath, destDir | files | 目录树导出 |
| reveal_in_explorer | relPath | 无 | opener 插件 |
| open_external | url | 无 | 仅 http/https，先确认 |

事件：index-status 的 payload 为 camelCase 的 IndexStatusView（state、done、total、pageCount、message），由 index_rebuild 与 workspace 打开后的后台重建发射。

### 4.5 文件访问边界

- 前端不启用 @tauri-apps/plugin-fs，不直接读写任何文件。
- tauri.conf.json 的 capabilities 只开放 core、dialog、opener、single-instance 与自定义命令；不开放 shell、http、fs。
- CSP：default-src 'self'；img-src 'self' blob: data:；style-src 'self' 'unsafe-inline'；script-src 'self'。禁止远程脚本。
- 所有路径参数在 Rust 侧做「相对路径 + 规范化 + 前缀校验」，拒绝 ..、绝对路径、盘符、UNC。


## 5. 数据存储模型

### 5.1 不可协商的存储规则

以下七条是硬约束，任何里程碑都不得修改：

- 工作区是一个用户文件夹；.sujian/ 下放 workspace.json、index.db、assets/、history/、trash/。
- 笔记本、分区是目录，每层一个 notebook.json / section.json 存名称、图标、排序。
- 页是一个 .md 文件，文件名 = 清洗后的标题，冲突时追加 (2)。
- 页面 frontmatter 字段：id(UUID/ULID)、title、created(ISO8601 带时区)、updated、tags。
- 正文永远是合法 Markdown，禁止把正文存进 SQLite。
- 脑图与画板用自定义 fence 引用 assets 下的文件（格式见 5.8）。
- index.db 只做索引加速，必须能做到「删掉后全量重建」。

推论：

1. 导航结构以磁盘目录为准，index.db 不参与「有哪些页」的判定。
2. 搜索索引中的文本是索引数据，不是正文；删掉 index.db 后搜索能力必须完整恢复。
3. 任何元数据修复只能补缺失字段，不得覆盖用户已有的有效值。

### 5.2 工作区布局

```
我的笔记/                              <- 用户选择的文件夹，工作区根
├─ .sujian/
│  ├─ workspace.json
│  ├─ index.db                        <- 可删除，启动自动重建
│  ├─ assets/
│  │  └─ 01JBXQ8Z3K4M5N6P7Q8R9S0T1V/  <- pageId
│  │     ├─ images/
│  │     │  └─ 01JC0A1B2C3D4E5F6G7H8J9K0M.png
│  │     ├─ mindmap-01JD2E3F4G5H6J7K8M9N0P1Q2R.json
│  │     └─ draw-01JE3F4G5H6J7K8M9N0P1Q2R3S.excalidraw
│  ├─ history/
│  │  └─ 01JBXQ8Z3K4M5N6P7Q8R9S0T1V/
│  │     └─ 20261201T080211004Z-a1b2c3d4.md
│  ├─ logs/
│  │  └─ sujian-2026-12-02.log     <- 工作区日志，保留 7 天
│  └─ trash/
│     └─ 01JF4G5H6J7K8M9N0P1Q2R3S4T/
│        ├─ meta.json
│        └─ payload/
├─ 工作/
│  ├─ notebook.json
│  ├─ 项目/
│  │  ├─ section.json
│  │  ├─ 需求评审.md
│  │  └─ 需求评审 (2).md
│  └─ 未分区/
│     ├─ section.json
│     └─ 随手记.md
└─ 生活/
   └─ notebook.json
```

- 用户可见的只有笔记本、分区、.md 文件；.sujian 在资源管理器中默认隐藏（设置隐藏属性，失败不阻断）。
- 工作区内允许用户放入其他文件（如图片、PDF），素笺不索引、不修改、不删除它们。
- 工作区根不允许再嵌套另一个工作区（子目录含 .sujian 时，打开父目录只把子目录当作普通目录忽略）。

### 5.3 workspace.json

```json
{
  "schemaVersion": 1,
  "id": "01JBXQ8Z3K4M5N6P7Q8R9S0T1V",
  "name": "我的笔记",
  "created": "2026-12-01T15:47:03.512+08:00",
  "updated": "2026-12-01T16:02:11.004+08:00",
  "settings": {
    "theme": "system",
    "editorFontSize": 16,
    "accentColor": "",
    "readingFont": "system",
    "editorLineWidth": 760,
    "editorLineHeight": 1.75,
    "uiDensity": "comfortable",
    "cornerRadius": 12,
    "autoSaveDelayMs": 800,
    "defaultNotebookId": null,
    "lastOpenPage": "工作/项目/需求评审.md",
    "expandedPaths": ["工作", "工作/项目"]
  }
}
```

- schemaVersion 当前为 1；大于 1 时拒绝打开并返回 WORKSPACE_VERSION_TOO_NEW，不得降级读写。
- settings 只存界面偏好，不存业务数据；lastOpenPage 与 expandedPaths 用于启动恢复。
- theme 取值 plain / ink / paper / system，兼容旧值 light / dark；autoSaveDelayMs 允许 400–5000。
- editorFontSize 14–20；editorLineWidth 640–900；editorLineHeight 1.4–2.0；cornerRadius 0–16；accentColor 为 #rrggbb 或空；readingFont 取 system / serif / song / mono；uiDensity 取 compact / comfortable。
- 未知字段原样保留并写回，保证降级不丢配置。
- 写入走 5.13 原子写。

### 5.4 notebook.json 与 section.json

```json
{
  "schemaVersion": 1,
  "id": "01JBXQ8Z3K4M5N6P7Q8R9S0T1V",
  "name": "工作",
  "icon": "📘",
  "order": 100,
  "created": "2026-12-01T15:47:03.512+08:00",
  "updated": "2026-12-01T16:02:11.004+08:00"
}
```

- 目录名 = 清洗后的 name，冲突加 (2)；name 保留原文，用于显示。
- icon 为单个 emoji 或空字符串；空字符串回退到默认图标；长度上限 8 个码位。
- order 为整数，步长 100；重排时按当前顺序重写为 100、200、300…；order 相同则按 name 的自然序（localeCompare zh-CN）兜底。
- id 在笔记本/分区整个生命周期不变；移动分区不做，v0.1 只支持页移动。
- 读取失败（缺失或 JSON 损坏）：目录仍出现在导航中，name 用目录名，icon 为空，order 用 999999，并在节点上标记 broken；不阻断其他节点。
- 没有 notebook.json 的目录不视为笔记本，但其中若含 section.json 或 .md，不递归猜测，直接忽略。

### 5.5 页文件与命名

- 页文件路径：<笔记本目录>/<分区目录>/<文件名>.md。
- title 是显示名，允许包含 / : 等不能进文件名的字符；文件名是 title 经清洗后的派生值。
- title 为空或清洗后为空时，显示「未命名」。
- 页面列表显示 frontmatter.title；title 与文件名不一致是允许的，但新建与重命名必须同步。

清洗算法（唯一实现：src-tauri/src/fsx/winpath.rs 的 sanitize_name）：

1. Unicode NFC 规范化，去除首尾空白。
2. 控制字符（U+0000–U+001F、U+007F）与 < > : " / \ | ? * 替换为半角空格。
3. 连续空白（含全角空格 U+3000）压缩为一个半角空格。
4. 去掉结尾的点和空格；去掉开头的点。
5. 结果为空则返回「未命名」。
6. 若名称（忽略扩展名、转大写）属于保留字集合，则前缀下划线。保留字：CON、PRN、AUX、NUL、COM1–COM9、LPT1–LPT9、CONIN$、CONOUT$，以及上标形式 COM¹²³ / LPT¹²³。
7. 截断到 80 个 Unicode 码位，截断后重复第 4 步。
8. 名称不得为 .sujian。

冲突处理：

- 同一父目录下，文件与目录共享命名空间，比较时用 NFC + 小写（近似 Windows 不区分大小写）。
- 首次冲突追加「 (2)」，之后「 (3)」…「 (999)」；仍冲突则追加「-<ulid 后 8 位>」。
- 后缀加在扩展名之前：需求评审 (2).md。
- 检测与创建必须在同一把写锁内完成，避免竞态。

重命名流程：

1. 校验新 title、计算目标文件名、冲突检测。
2. 读原文件，改写 frontmatter.title 与 updated。
3. 在目标目录写临时文件，MoveFileExW 到目标文件名（目标不存在）。
4. 删除旧文件。
5. 更新索引。
若第 4 步失败，允许两份同 id 文件短暂共存；启动扫描发现重复 id 时，保留文件名与 title 清洗结果一致的一份，另一份移入回收站并记录日志。

移动页（page_move）：

- 只改变父目录，文件名可因冲突重命名；pageId、created、正文不变，updated 不变。
- assets/history 目录按 pageId 存放，不随移动复制或改名。
- 移动后若新位置存在同名页，按冲突规则追加 (2)。

### 5.6 frontmatter

```yaml
---
id: 01JBXQ8Z3K4M5N6P7Q8R9S0T1V
title: 需求评审
created: 2026-12-01T15:47:03.512+08:00
updated: 2026-12-01T16:02:11.004+08:00
tags:
  - 工作
  - 重要
---
```

| 字段 | 类型 | 规则 |
| --- | --- | --- |
| id | string | ULID，26 位 Crockford Base32，大写；页面创建时生成，永不变 |
| title | string | 原文显示名，trim 后 1–120 字符；缺失或为空时用文件名（去扩展名）填充并写回，仍为空则写「未命名」 |
| created | string | ISO8601 带时区，毫秒精度，例如 2026-12-01T15:47:03.512+08:00；创建后不变 |
| updated | string | 同上；每次成功保存正文、重命名、移动、恢复历史时更新 |
| tags | string[] | 0–32 个；每个 trim、NFC、≤32 字符；去重；空值移除；按输入顺序写回 |

- 键顺序固定为 id、title、created、updated、tags，之后是未知字段（保持原有相对顺序）。
- 未知字段用 IndexMap 原样保留，写回时置于 tags 之后，不得丢弃。
- 时间一律用本机时区偏移写入（如 +08:00），解析时接受 Z 与其他偏移，统一转本地时区显示。
- frontmatter 与正文之间恰好一个空行；文件开头必须是 ---；缺少 frontmatter 的非空 .md 视为「裸页」：
  - 列表可见，title 用文件名，id 临时生成；
  - 首次打开时提示「补充页面信息」，确认后备份原文件到 history，再写入完整 frontmatter；
  - 自动重建索引时不改写裸页，只在索引中标记 needsFrontmatter。
- YAML 语法错误：页面只读，导航中标记 broken，打开时显示错误与「备份并修复」；修复会先把原文件完整复制到 history，再写入新 frontmatter，正文逐字保留。
- 空文件（0 字节）按「未命名 + 空正文」处理，首次保存时补 frontmatter。
- 写入 frontmatter 使用 serde_yaml_ng 序列化，禁止手工拼字符串。

### 5.7 正文 Markdown 规范

正文必须满足：CommonMark 0.30 语法 + GFM 表格/任务列表/删除线 + ==高亮==（Obsidian 兼容扩展），且不使用 HTML。

| 元素 | 语法 | 序列化规则 |
| --- | --- | --- |
| 段落 | 空行分隔 | 段内保留单个换行时输出硬换行 |
| 标题 | # 到 ###### | ATX，井号后一个空格 |
| 加粗 | **文本** | 统一双星号 |
| 斜体 | *文本* | 统一单星号 |
| 删除线 | ~~文本~~ | 原样 |
| 高亮 | ==文本== | 原样 |
| 行内代码 | 反引号 | 内容含反引号时用双反引号包裹 |
| 链接 | [文本](url) | 仅内联链接；不生成引用式链接 |
| 图片 | ![alt](path) | 路径规则见 5.9 |
| 无序列表 | - 项 | 统一使用 -，缩进 2 空格 |
| 有序列表 | 1. 项 | 保留起始编号，逐项递增 |
| 任务列表 | - [ ] / - [x] | 未完成在前不强制，保持原顺序 |
| 引用 | > 文本 | 每行一个 >；嵌套用 >> |
| 代码块 | 三反引号 + 语言 | 语言为空则不写 info string |
| 表格 | 管道表格 | 左对齐分隔行，单元格只允许行内内容 |
| 分割线 | --- | 前后各一个空行 |
| 硬换行 | 行尾两个空格 | 读取兼容反斜杠换行，写出统一两个空格 |

- 不生成 HTML；读取时禁用 markdown-it 的 html 选项，原始 HTML 按纯文本显示。
- 不支持脚注、公式、定义列表、引用式链接、自动链接、Mermaid 特殊语义；遇到的语法按普通段落或代码块保留，不得丢字。
- 序列化必须幂等：对同一文档连续序列化两次，字节完全一致。语料位于 src/editor/__tests__/corpus/，至少 20 篇，覆盖中文、表格、任务列表、嵌套引用、代码围栏、自定义块。
- 解析必须容忍空行、行尾空格、CRLF；保存统一为 LF。
- 空正文序列化为空字符串；文件此时只含 frontmatter 与结尾换行。

### 5.8 自定义块 fence

脑图与画板都用 fenced code block 表示，fence 的第一行是固定 info string，第二行是一行 JSON。

````markdown
```sujian:mindmap
{"file":"assets/01JBXQ8Z3K4M5N6P7Q8R9S0T1V/mindmap-01JD2E3F4G5H6J7K8M9N0P1Q2R.json","title":"产品结构"}
```
````

````markdown
```sujian:draw
{"file":"assets/01JBXQ8Z3K4M5N6P7Q8R9S0T1V/draw-01JE3F4G5H6J7K8M9N0P1Q2R3S.excalidraw","title":"流程草图"}
```
````

规则：

- info string 精确为 sujian:mindmap 或 sujian:draw，大小写敏感，前后不得有空格。
- JSON 必须单行、紧凑、UTF-8；固定键序 file、title；多余键忽略但不得丢弃（写回时按字母序追加在 title 后）。
- file 相对 .sujian/ 解析，必须匹配 assets/<pageId>/(mindmap|draw)-<ulid>.(json|excalidraw)，解析后不得逃出 .sujian/assets。
- title 用于占位、无障碍与导出，1–120 字符。
- 文件不存在：块进入 missing 状态，显示「文件已丢失」与「重新创建」，fence 原样保留；再次编辑并保存会以同一路径重建文件。
- JSON 非法、file 缺失或路径不匹配：该 fence 不解释，降级为普通代码块并原样保留；用户可在源码模式修正 JSON，重新打开页面后恢复为脑图块。v0.1 不提供独立修复面板。
- 未知的 sujian: 前缀（例如 sujian:chart）按普通代码块原样保存，不解释。
- 序列化不得重排正文其他部分，不得改变 fence 之外的字节。

### 5.9 assets 布局

```
.sujian/assets/<pageId>/
├─ images/<ulid>.<png|jpg|jpeg|gif|webp>
├─ mindmap-<ulid>.json
├─ mindmap-<ulid>.svg
└─ draw-<ulid>.excalidraw
```

- pageId 来自页面 frontmatter.id；页面移动后不变，因此资源目录无需搬动。
- 图片：单张 ≤ 20MB；扩展名白名单 png/jpg/jpeg/gif/webp；落盘前校验文件头魔数，不匹配返回 UNSUPPORTED_FORMAT。
- 图片在正文中的路径固定写成 .sujian/assets/<pageId>/images/<ulid>.<ext>。
- 路径解析规则（全应用唯一）：
  - 以 .sujian/ 开头的链接，相对工作区根解析；
  - 其余相对链接，相对当前页所在目录解析；
  - 绝对路径、盘符、.. 一律拒绝渲染，显示占位。
- 这样页面移动、重命名都不会破坏图片链接，代价是外部编辑器可能无法解析 .sujian 路径，导出时重写（见 5.12 导出规则）。
- 脑图文件结构：{"version":1,"kind":"mindmap","updated":"<ISO8601>","title":"<标题>","data":<mind-elixir getData() 的原样 JSON>}。
- 脑图缩略缓存与 JSON 同 stem、同目录，扩展名为 .svg；每次保存随 JSON 一起落盘，仅供卡片态展示，丢失不影响编辑。
- 画板文件为 Excalidraw 原生场景：type、version、source 为 "sujian"、elements、appState（仅保留 viewBackgroundColor 与 gridSize）、files。
- 画板缩略缓存与 `.excalidraw` 同 stem、同目录，扩展名为 `.svg`；卡片只读取缓存，不启动 Excalidraw 运行时。
- 画板内嵌图片在保存时落到同页 `images/<ulid>.<ext>`；场景的 `files` 记录 `{id, mimeType, assetPath}`，打开时由 `image_read` 回填 dataURL。历史文件中的内嵌 dataURL 仍可读取。
- 删除页时整个 assets/<pageId> 随页进入回收站；删除块时不自动删除文件（v0.1 不做孤儿清理，避免误删共享资源）。


### 5.10 index.db

位置：<工作区>/.sujian/index.db。它只服务于树排序辅助、全文搜索与最近修改列表，不是正文存储，也不是页面存在性的来源。

连接与 PRAGMA：

```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 3000;
```

表结构（schema_version = 3）：

```sql
CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;

CREATE TABLE pages (
  id TEXT PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  notebook_rel_path TEXT NOT NULL,
  section_rel_path TEXT NOT NULL,
  created TEXT NOT NULL,
  updated TEXT NOT NULL,
  excerpt TEXT NOT NULL DEFAULT '',
  tags_text TEXT NOT NULL DEFAULT ''
) STRICT;

CREATE INDEX idx_pages_updated ON pages(updated DESC);
CREATE INDEX idx_pages_notebook ON pages(notebook_rel_path);
CREATE INDEX idx_pages_section ON pages(section_rel_path);

CREATE TABLE page_tags (
  page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  PRIMARY KEY (page_id, tag)
) STRICT;

CREATE INDEX idx_page_tags_tag ON page_tags(tag);

CREATE VIRTUAL TABLE pages_fts USING fts5(
  page_id UNINDEXED,
  title,
  body,
  tags_text,
  tokenize = 'unicode61',
  prefix = '1 2 3 4'
);
```

- pages 表不保存完整正文；excerpt 是上限 200 字的索引摘要，只用于结果展示，不反向作为页面正文读取。此字段与早期契约不同，见 ADR 0004。
- pages_fts.body 是索引数据：写入前由 Markdown 提取纯文本（去语法符号、保留文字），再经 segment_cjk 在每个汉字之间插入空格；snippet() 的结果展示前由 compact_snippet 去掉这些空格。
- pages 的 path 是工作区相对 POSIX 路径；notebook_rel_path/section_rel_path 由路径前两段派生，用于筛选。索引不参与页面存在性判定。
- 索引不保存 size/mtime/needs_frontmatter；启动时版本与 FTS 表匹配即复用，外部修改需手动重建或后续补扫描（见 ADR 0004）。
- meta 键：schema_version、built_at。
- schema_version 不匹配、FTS 表缺失或数据库损坏时，删除或隔离旧库并后台重建。

#### 5.10.1 全量重建

触发：用户点「重建索引」、index.db 缺失或损坏、schema_version 不匹配、FTS 表缺失，或打开工作区时索引状态不是 ready。

1. 取得写锁，关闭数据库连接。
2. 删除 index.db、index.db-wal、index.db-shm。
3. 重建 schema，写入 meta。
4. walkdir 遍历工作区，跳过 .sujian 与以 . 开头的目录，不跟随符号链接。
5. 对每个 .md：解析 frontmatter；失败则记录 broken 并以文件名作为 title；提取纯文本与标签。
6. 每 100 页一个事务，插入 pages、page_tags、pages_fts；每批后通过 index-status 报告 done/total。
7. 返回页数并置 ready；目标 500 页 5 秒内完成。打开工作区触发的重建在 Tauri spawn_blocking 中执行，不阻塞命令返回。

重建过程不修改任何 .md 文件；裸页只在 needs_frontmatter 标记，由用户打开时确认修复。

#### 5.10.2 增量维护

| 时机 | 行为 |
| --- | --- |
| 启动 | 校验 meta 与 FTS 表；缺失、旧版或损坏时建立空库并在后台重建；可用时直接复用，不做 mtime 全量比对 |
| 保存页 | 同一命令内更新该页三张表；索引失败只标记 stale，不回滚保存 |
| 重命名/移动 | 按 pageId 删除旧行后插入新行，FTS 同步；移动分区时按新路径重索引子树 |
| 删除页 | 删除 pages 行（级联 page_tags）与 FTS 行 |
| 手动重建 | 走 5.10.1 |

索引连接失败或 SQLITE_CORRUPT：把文件改名为 index.db.bad-<时间戳>，立即重建，向用户提示一次「索引已重建」。任何情况下都不得让索引故障阻断笔记读写。

#### 5.10.3 查询构造

1. 输入 trim、NFC，按空白与中英文标点切成最多 8 个词项，每项 ≤ 64 字符。
2. 每个词项经 segment_cjk 在汉字之间插入空格；双引号翻倍转义后整体包成短语并加 *，例如「项目 计划」得到 "项 目"* AND "计 划"*。
3. FTS 查询只匹配 pages_fts；标题命中由 p.title LIKE 逐个词项兜底（ESCAPE '\'），再与 FTS 结果合并。
4. 1 字起都走 FTS，不存在 1–2 字的文件扫描分支。
5. 笔记本、分区、标签过滤分别用 notebook_rel_path、section_rel_path、page_tags 子查询，不拼进 MATCH 字符串。

```sql
WITH fts_matches AS (
  SELECT page_id AS id,
         bm25(pages_fts, 0.0, 5.0, 1.0, 3.0) AS score,
         snippet(pages_fts, 2, '«', '»', '…', 18) AS snippet
  FROM pages_fts
  WHERE pages_fts MATCH ?1
)
SELECT p.id, p.path, p.title, p.notebook_rel_path, p.section_rel_path,
       p.updated,
       CASE WHEN (p.title LIKE ?2 ESCAPE '\') THEN 0 ELSE 1 END AS title_rank,
       COALESCE(f.snippet, p.excerpt) AS excerpt,
       COALESCE(f.score, 0.0) AS score
FROM pages p
LEFT JOIN fts_matches f ON f.id = p.id
WHERE (f.id IS NOT NULL OR (p.title LIKE ?2 ESCAPE '\'))
  AND (?3 IS NULL OR p.notebook_rel_path = ?3)
  AND (?4 IS NULL OR p.section_rel_path = ?4)
  AND (?5 IS NULL OR EXISTS (
        SELECT 1 FROM page_tags t WHERE t.page_id = p.id AND t.tag = ?5))
ORDER BY title_rank ASC, score ASC, p.updated DESC
LIMIT ?6 OFFSET ?7;
```

- bm25 权重顺序与 FTS 列一一对应（page_id 列权重 0），列数为 4；单个词项时标题 LIKE 与 FTS 结果合并，不重复计数。
- 摘要中的 « » 由前端转义后替换为高亮标签，禁止把 snippet 当 HTML 插入；汉字之间的分词空格由 compact_snippet 去除。
- 返回结构含 mode 字段（fts / title）；「仅标题」为 title，其余为 fts。

#### 5.10.4 纯文本提取

- 去掉 frontmatter 后逐行扫描：删除标题井号、列表符号、引用符号、强调标记（* _ ~ =）、图片与链接的 URL（保留链接文字）、代码围栏行（保留代码内容）。
- 自定义块只索引 title，不索引 JSON。
- 表格保留单元格文字，用空格分隔。
- 连续空白压缩为一个空格；当前不截断单页正文，超长页会线性增加索引体积（见 ADR 0004）。

#### 5.10.5 1–2 字查询

- 不再遍历工作区文件。segment_cjk 让每个汉字单独成为一个 FTS token，查询也按同样方式切分，因此 1 个汉字即可命中。
- 每个词项是一个短语前缀，全部词项 AND；摘要由 FTS5 snippet() 生成，不从磁盘读正文。
- 预算：500 页工作区 200ms 内返回。索引未就绪时命令返回 DB_ERROR，前端显示重建进度而不是静默空结果。

### 5.11 history

位置：.sujian/history/<pageId>/<UTC 时间>-<内容哈希前 8 位>.md。文件名示例：20261201T080211004Z-a1b2c3d4.md。

- 每个文件是完整页面快照（frontmatter + 正文），保证可逐字恢复。
- 快照时机：保存后，若正文与最近快照不同，且距最近快照 ≥ 5 分钟，则写入当前内容快照；历史面板提供「创建快照」手动入口，手动快照忽略节流。
- 保留策略：每页最多 50 个版本、最多保留 30 天；写入后清理超出部分，应用启动时再执行一次幂等清理；只删本应用生成的命名格式，其他文件不动。
- 列表：读目录、按时间倒序，返回 versionId（文件名）、时间、字数、字符数、文件大小；不查数据库。
- 预览：返回 frontmatter 中的 title 与正文，不返回原始 frontmatter。
- 对比：使用 diff 7.0.0 的 diffLines 计算行级差异；支持「选中一个版本 vs 当前内容」与「两个版本互比」，左右分栏高亮。
- 恢复：
  1. 对当前磁盘内容强制快照（即使距上次快照不足 5 分钟）。
  2. 读取目标版本，保留当前 id（保证 assets 可寻址），updated 改为当前时间，其余字段按版本内容。
  3. 原子写回页面文件，更新索引，返回 PageMeta。
- 恢复是破坏性操作，按 6.2 二次确认。

### 5.12 export

v0.1 支持当前页的 Markdown 包、独立 HTML 与 PDF 打印导出。

- Markdown：单页导出到 <destDir>/<清洗后的 title>.md，资源复制到 <destDir>/assets/<pageId>/；正文中的 .sujian/assets/<pageId>/... 改写为 assets/<pageId>/...，保证脱离素笺仍能显示图片。目标已存在时追加 (2)，不覆盖用户已有文件。
- HTML：前端按编辑器同一套 Markdown 方言解析正文（含高亮、任务列表、脑图/画板 fence），内联 CSS 并复用工作区字体、字号、行高与主色。图片经 image_read 转为 base64 data URL，脑图/画板经 mindmap_load、draw_load 取得 SVG 缩略图后内联；缺失资源降级为占位文案，不阻断整页导出。完整 HTML 交 Rust page_export_html 原子写入用户选择的绝对路径，扩展名固定为 .html。
- PDF：使用 WebView 的系统打印能力（window.print()）。导出前把同一份 HTML 临时挂到 #sujian-print-root，仅打印时显示，正文与图片加载完成后弹出打印对话框，用户选择「另存为 PDF」；打印结束后清理 DOM 并恢复标题。不引入独立 PDF 排版引擎。
- 三类导出都只处理当前页；笔记本级 Markdown 导出留待后续里程碑。
- 失败返回 EXPORT_FAILED（Markdown 目录导出可能保留已写文件，提示目标目录可能不完整）；HTML 写入失败不修改原文件。

### 5.13 原子写入

所有文本与 JSON 落盘统一走 fsx/atomic.rs，禁止原地覆盖。

1. 在目标同目录创建临时文件 .sujian-tmp-<ulid>。
2. 写入字节，flush，sync_all。
3. 用 MoveFileExW 替换目标，标志 REPLACE_EXISTING | WRITE_THROUGH；路径先经 to_extended 包装。
4. 失败时删除临时文件并返回 IO_ERROR（带目标相对路径）。
5. 重命名类操作用 MoveFileExW 且不带 REPLACE_EXISTING，目标存在即 NAME_CONFLICT。
6. 启动时清理 24 小时前的 .sujian-tmp-* 残留，跳过正在使用的句柄。

新建目录用 create_dir_all；目录内先写元数据再写内容，保证半成品目录可被下次启动识别。

### 5.14 外部修改与冲突

- page_read 返回 meta.mtimeMs；page_save 必须带 baseMtimeMs 与 force。
- 保存前 stat 磁盘 mtime：与 baseMtimeMs 相同则正常写；不同则计算磁盘内容哈希，与 baseHash 不同才判冲突。
- 冲突返回 CONFLICT_EXTERNAL_CHANGE，前端重新读取磁盘版本，提供三个选项：重新加载（丢弃本地）、覆盖保存（force = true）、另存为副本（新建页）。
- 禁止默认覆盖；禁止只比较文件大小。
- 外部删除：保存时目标不存在则提示「文件已被移除」，允许另存为副本。
- 外部编辑的页在页面列表上标 dirty-external 圆点，获焦时提示。

### 5.15 trash

位置：.sujian/trash/<entryId>/，entryId 为 ULID。

```
.sujian/trash/<entryId>/
├─ meta.json
└─ payload/
   ├─ <page>.md            # 或整个分区/笔记本目录
   └─ assets/...           # 页对应的资产，按需
```

meta.json：

```json
{
  "schemaVersion": 1,
  "id": "01JF4G5H6J7K8M9N0P1Q2R3S4T",
  "kind": "page",
  "title": "需求评审",
  "originalRelPath": "工作/项目/需求评审.md",
  "deletedAt": "2026-12-01T16:10:00.000+08:00",
  "pageId": "01JBXQ8Z3K4M5N6P7Q8R9S0T1V",
  "notebookId": "01JBXQ8Z3K4M5N6P7Q8R9S0T1W",
  "sectionId": "01JBXQ8Z3K4M5N6P7Q8R9S0T1X"
}
```

- 删除页：移动页面文件，连同 assets/<pageId> 与 history/<pageId> 一起移入 payload。
- 删除分区/笔记本：整个目录移入 payload，kind 标记 section / notebook。
- 恢复：按 originalRelPath 还原；父目录缺失时用 meta 中的名称重建 notebook.json / section.json；目标冲突时在名称后加 (2)。
- 彻底删除与清空回收站不可逆，按 6.2 处理。
- 回收站条目保留 30 天；应用启动时执行一次幂等清理，超过 30 天的条目自动彻底删除。
- 损坏的 meta 条目显示为「无法恢复」，只能彻底删除；彻底删除与清空回收站需输入「删除」二次确认。
- 回收站大小在设置页只读展示。

### 5.16 版本与迁移

- workspace.json.schemaVersion 当前 1；index.db 的 meta.schema_version 当前 3（搜索索引变更见 ADR 0004）。
- 打开更高版本工作区直接拒绝，返回 WORKSPACE_VERSION_TOO_NEW，并提示升级应用；不得尝试读取。
- 迁移规则：每次版本 +1 提供 up 函数；迁移前把 workspace.json 复制为 workspace.v<旧版本>.bak；迁移失败回滚并保留备份。
- 迁移只改元数据，不改正文；不得在迁移中重写 .md。
- 数据格式的任何变化都必须先更新本章并新增 ADR，否则视为违规。

### 5.17 Windows 路径规则

- 内部一律使用工作区相对 POSIX 路径（/ 分隔，UTF-8）；只在文件系统边界转换成 PathBuf。
- 绝对路径统一经 to_extended 包装：
  - 盘符路径 C:\a\b 变为 \\?\C:\a\b；
  - UNC 路径 \\server\share 变为 \\?\UNC\server\share。
- 拒绝：含 .. 的路径、绝对路径、盘符相对路径（C:foo）、UNC、末尾带空格或点的段、空段。
- 根路径校验：必须存在、是目录、可写（创建并删除探测文件）；根路径长度 ≤ 200 字符。
- 单段名称长度 ≤ 80 码位；完整路径 ≤ 30000 字符；超过 240 字符时在 UI 提示可移植性风险。
- 保留字检查对每一段生效，包括带扩展名的形式（CON.md 也非法）。
- 大小写比较用 NFC + 小写近似 Windows 行为；不处理土耳其语 I 等极端区域设置差异。
- 文件名与路径必须是合法 UTF-8（来自有效 UTF-16）；遇到孤立代理项返回 INVALID_PATH 并跳过该文件，记录日志。
- 中文、日文、韩文、emoji 名称必须有单测覆盖；不允许使用任何 ANSI Win32 API 读写文件名。
- 隐藏 .sujian：尝试设置 FILE_ATTRIBUTE_HIDDEN，失败仅记录日志，不影响功能。

### 5.18 工作区备份与恢复

- 备份把整个工作区写成 zip，包含 .sujian、笔记本/分区元数据、页面、历史与回收站；排除可重建的 index.db、index.db-wal、index.db-shm 与 .sujian-tmp-* 临时文件。
- 备份目标必须是工作区之外的已存在文件夹；文件名「<工作区名>-备份-YYYYMMDD-HHMM.zip」，重名追加 (2)。备份期间持有写锁，避免遍历到半写入文件。
- 恢复前校验 zip：条目数 ≤ 200000、解压总量 ≤ 8 GiB、拒绝路径穿越与符号链接、必须包含 .sujian/workspace.json；目标文件夹必须为空，或本身已是素笺工作区（含 workspace.json），否则拒绝。
- 恢复目标不能位于当前打开的工作区内；恢复过程覆盖同名文件，不删除目标中的其他文件，随后删除旧索引并调用 workspace::open 切换工作区。UI 在选择 zip、选择目标之后再弹一次覆盖确认，取消不写入。
- 备份不加密。zip 可能含历史版本与回收站中的内容；分享备份前应自行检查。


## 6. 交互规范

### 6.1 快捷键

| 快捷键 | 作用范围 | 行为 |
| --- | --- | --- |
| Ctrl+N | 全局 | 在当前分区新建页；焦点在笔记本上则建到「未分区」；无工作区时先选择工作区 |
| F2 | 页面列表 | 重命名当前页；页改 title，文件名同步 |
| Ctrl+K | 全局 | 打开快速切换：最近访问 10 页 + 最近修改 10 页，可按标题、路径、拼音首字母匹配 |
| Ctrl+S | 全局 | 立即保存当前页，忽略防抖，显示「已保存」 |
| Ctrl+Shift+F | 全局 | 打开全局搜索面板并聚焦输入框 |
| Ctrl+W | 全局 | 关闭当前页签；脏页先保存 |
| Ctrl+Tab / Ctrl+Shift+Tab | 全局 | 下一个 / 上一个页签 |
| Enter | 分区页签 | 打开当前分区 |
| ↑ / ↓ | 页面列表 | 移动焦点并打开页面 |
| Home / End | 页面列表 | 跳到第一页 / 最后一页 |
| Delete | 页面列表 | 删除选中页，进入二次确认 |
| Esc | 全局 | 关闭菜单/浮层；块全屏时退出全屏；搜索面板或快速切换打开时关闭 |
| Ctrl+B / Ctrl+I | 编辑器 | 加粗 / 斜体 |
| Ctrl+Z / Ctrl+Shift+Z | 编辑器 | 撤销 / 重做 |
| / | 编辑器空段落 | 打开斜杠菜单 |

- 快捷键在输入框聚焦时让位给输入框原生行为（Ctrl+N 等全局组合除外）。
- 不允许出现两处绑定同一快捷键；绑定集中在 src/app/shortcuts.ts。
- 菜单项右侧展示对应快捷键，Mac 符号不使用（只发 Windows）。

### 6.2 破坏性操作与二次确认

所有会丢数据或改结构不可逆的操作必须二次确认。确认对话框默认焦点在「取消」，Esc 关闭。

| 操作 | 第一级 | 第二级 |
| --- | --- | --- |
| 删除页/分区/笔记本 | 「将移到回收站，可随时恢复」+ 名称 | 不需要 |
| 恢复历史版本 | 「当前内容会先备份到历史」+ 版本时间 | 按钮「恢复此版本」 |
| 彻底删除回收站条目 | 「此操作不可撤销」 | 输入「删除」才启用按钮 |
| 清空回收站 | 显示条目数与占用空间 | 输入「删除」才启用按钮 |
| 覆盖外部修改 | 展示磁盘修改时间与本地修改时间，默认「重新加载」 | 选择「覆盖保存」后再确认一次 |
| 从备份恢复工作区 | 说明同名文件会被覆盖并切换工作区 | 选择 zip 与目标文件夹后，按钮「开始恢复」 |
| 关闭窗口且有未保存内容 | 先自动保存；失败才弹窗 | 「放弃修改并关闭」需再次确认 |

文案示例（必须出现在 UI 中，不得临时改写）：

- 删除页：标题「删除“需求评审”？」正文「这个页面会移到回收站，你可以在回收站里恢复它。」按钮「移到回收站」「取消」。
- 清空回收站：标题「清空回收站？」正文「回收站中的 12 个条目将被永久删除，此操作不可撤销。」按钮「继续」「取消」；第二级标题「确认永久删除」正文「请输入“删除”以确认。」。
- 冲突：标题「文件已在磁盘上被修改」正文「“需求评审.md”的修改时间晚于你最后一次保存。你可以重新加载磁盘版本，或覆盖保存。」按钮「重新加载」「覆盖保存」「另存为副本」。

- 危险按钮使用危险色，且不与「取消」相邻摆放位置互换。
- 禁止用 Toast 代替确认，禁止「按住 3 秒」之类非常规交互。

### 6.3 菜单

冒泡菜单（选中文本时出现）：

- 加粗、斜体、删除线、高亮、行内代码、链接、清除格式。
- 链接使用 Radix Popover，输入 URL；空 URL 表示移除链接；粘贴的 URL 自动补 https:// 仅在明确是域名时。
- 键盘：Ctrl+B/I 直接生效；菜单内可用方向键与 Enter。

斜杠菜单：

- 仅在空段落输入 / 时触发，且输入法不在 composing 状态。
- 分组：基础（正文、标题 1–3、引用、分割线）、列表（无序、有序、任务）、插入（代码块、表格、图片、脑图、画板）。
- 输入后续字符进行过滤；↑↓ 选择，Enter 执行，Esc 关闭；选中后删除触发用的 /。
- 中文输入法下若 / 被吞掉，不强行拦截按键，允许用户切换输入法后再触发。

导航采用三段式：左侧笔记本图标栏 → 顶部分区页签 → 页面列表，不使用文件夹树。

导航区右键菜单：

- 笔记本栏：新建分区、新建页面、上移 / 下移、重命名、删除。
- 分区页签：新建页面、上移 / 下移、重命名、删除。
- 页面列表：重命名（F2）、上移 / 下移、移动到分区…、复制路径、导出 Markdown/HTML/PDF、删除。
- 页面列表支持在同一分区内拖拽排序；跨分区只能用「移动到分区…」对话框，防止拖错层级。
- 笔记本与分区不提供拖拽移动。

快速切换（Ctrl+K）：

- 两组结果：最近访问 10 页、最近修改 10 页；重复页只在最近访问组出现。
- 输入即过滤；匹配标题、笔记本/分区路径与拼音首字母，采用子序列匹配并高亮命中字符；无结果显示「没有匹配的页面」。
- ↑↓ 选择，Enter 打开，Esc 关闭；打开后记录到最近访问。

全局搜索（Ctrl+Shift+F）：

- 输入 100ms 防抖后调用 search；结果按标题命中、正文 bm25、updated 倒序排列，显示标题、笔记本/分区路径与高亮片段。
- 筛选：笔记本、分区、标签、仅标题；分页每次 50 条，滚动到底部加载更多。
- 点击结果打开页并滚动到首个命中，命中词高亮 2 秒；正文无命中时回到页首并短暂高亮标题。
- 索引重建中显示进度条与已完成/总数；未就绪时不返回空结果，而是显示状态说明。

大纲（右栏，编辑态）：

- 只列 H1–H4，按层级缩进；滚动时当前标题高亮，点击平滑滚动到对应标题；父级标题可折叠。

### 6.4 保存状态与反馈

- 页签标题出现圆点表示有未保存修改；保存成功圆点消失。
- 右下角状态区四种状态：已保存 HH:mm、正在保存…、未保存、保存失败。
- 自动保存：停止输入 800ms 触发；持续输入时每 5 秒兜底一次；切换页签、失焦、关闭窗口立即 flush。
- Ctrl+S 始终立即保存，并在状态区短暂显示「已保存」。
- 保存期间禁止重复提交同一页；新输入到达时保存完成后再次排队。
- 冲突时冻结该页自动保存，显示顶部横幅，直到用户选择处理方式。
- 历史版本生成不打扰用户，不弹提示。

### 6.5 空状态与错误

- 无工作区：欢迎页，三个按钮「新建工作区」「打开文件夹」「最近的笔记」。
- 空笔记本：「还没有分区」+「在顶部的分区栏新建一个分区」。
- 空分区：「这个分区还没有页面」+「新建页面」；Ctrl+N 同样可用。
- 搜索无结果：「没有找到“关键词”」+ 提示「试试更短的关键词」。
- 回收站为空：「回收站是空的」。
- 页面损坏：正文位置显示错误卡片，包含原因与「复制详情」，正文原文件不被修改。
- 资源缺失：块内显示占位与重建按钮，不吞掉 fence。
- 错误 Toast：第一行现象，第二行可执行动作；详情抽屉里显示 code、message、path，可一键复制。
- 禁止把 Rust 堆栈或英文 io error 直接作为主文案。

### 6.6 键盘与可访问性

- 笔记本栏使用 button + aria-current；分区使用 role=tablist / tab + aria-selected；页面列表使用 role=listbox / option + aria-selected。
- 页面列表保持容器焦点，用 ↑ / ↓ / Home / End 移动选中项，不把每个页面做成独立 Tab 停靠点。
- 所有图标按钮必须有 aria-label；纯装饰图标 aria-hidden。
- 对话框使用 Radix Dialog，自动焦点陷阱、Esc 关闭、关闭后焦点回到触发元素。
- 焦点可见：统一 focus-visible ring，不允许 outline: none。
- 编辑器内 Tab 在代码块中插入缩进，其余位置不劫持 Tab；提供菜单项插入缩进。
- 颜色对比度正文 ≥ 4.5:1，深色主题正文与背景 ≥ 12:1；深浅主题都需检查。
- 动效克制：只做 120–160ms 的透明度与位移过渡，尊重 prefers-reduced-motion。

## 7. 代码规范

### 7.1 TypeScript

tsconfig 必须开启：

```json
{
  "strict": true,
  "noUncheckedIndexedAccess": true,
  "noImplicitOverride": true,
  "noUnusedLocals": true,
  "noUnusedParameters": true,
  "noFallthroughCasesInSwitch": true,
  "forceConsistentCasingInFileNames": true,
  "isolatedModules": true,
  "verbatimModuleSyntax": true
}
```

- 禁止 any。ESLint 规则 @typescript-eslint/no-explicit-any 为 error；禁止 @ts-ignore，@ts-expect-error 必须带原因注释。
- 禁止非空断言 !（入口 DOM 根节点除外，且必须带注释）。
- as 只允许出现在 IPC 边界与测试；业务代码用类型守卫与 zod 之外的显式解析（不引入 zod，手写 is 守卫）。
- 使用 union 字面量类型，不用 enum。
- 仅命名导出，不用 default export（ErrorBoundary 也必须命名导出）。
- 导入别名 @/ 指向 src；禁止跨 feature 深层相对路径。
- 类型定义与运行时值分离：type-only import 必须写 import type。
- 对数组下标访问的结果做 undefined 处理，不允许靠 ! 消除。

### 7.2 React

- 只写函数组件 + hooks；唯一例外是错误边界类组件。
- Props 类型命名 XxxProps；组件文件 PascalCase.tsx，工具文件 kebab-case.ts。
- 不在组件内定义需要稳定引用的对象/函数；必要时 useCallback/useMemo，但不做无依据的全局 memo。
- 列表 key 使用 relPath 或稳定 id，禁止用数组下标。
- 编辑器、脑图、画板各有一层 ErrorBoundary；块加载失败不影响整页。
- 懒加载块用 React.lazy + Suspense，fallback 为固定高度的骨架，避免布局跳动。
- 禁止用 useEffect 同步可推导状态；禁止在渲染期间发请求。
- DOM 测量（滚动同步、大纲高亮）使用 ResizeObserver/IntersectionObserver，不在 scroll 中同步布局。

### 7.3 状态管理

- Zustand 切片：workspace、tree、tabs、ui、search 五个 store，放在 src/stores。
- store 只存可序列化的 UI 状态与磁盘数据的只读缓存；TipTap 实例、DOM 引用、Blob URL 不入 store。
- 选择器尽量返回原始值；返回对象时使用 useShallow。
- 异步动作写在 store 的 action 里，统一 try/catch 转成 AppError。
- 页面正文只在编辑器内部维护；切换页签前先 flush。

### 7.4 Rust

- edition 2021；rustfmt 默认配置；clippy 不允许 warning。
- 存储层不依赖 tauri；命令层不拼路径、不读写文件。
- 命令统一 async fn，重活通过 tauri::async_runtime::spawn_blocking 执行，避免阻塞 IPC。
- 禁止 unwrap / expect / panic 出现在命令路径；测试可用 unwrap。
- 错误用 thiserror 定义，io::Error 映射为 IO_ERROR，并保留原始信息到 message。
- 持锁期间只做本次操作必需的 IO，不做无关计算；写锁粒度以一次操作为单位。
- 所有字符串路径拼接使用 PathBuf::push，禁止用 format! 拼反斜杠。
- 每个 storage 模块至少有一个 happy path 与一个错误路径单测。

### 7.5 错误模型

```rust
pub struct StorageError {
    pub code: ErrorCode,
    pub message: String,
    pub path: Option<String>,
}
```

- 序列化为 {"code":"NAME_CONFLICT","message":"...","path":"工作/项目"}。
- message 为英文技术描述，供日志与「复制详情」；用户界面文案由 code 映射到 zh-CN。
- path 为工作区相对路径；不泄露绝对路径。绝对路径只写日志。

| code | 触发场景 | 用户文案 |
| --- | --- | --- |
| WORKSPACE_NOT_FOUND | 工作区目录不存在 | 这个文件夹不存在，可能已被移动或删除。 |
| WORKSPACE_NOT_WRITABLE | 无写权限或只读 | 这个文件夹无法写入，请检查权限或换一个位置。 |
| WORKSPACE_VERSION_TOO_NEW | schemaVersion 更高 | 这个工作区由更新版本的素笺创建，请升级应用。 |
| INVALID_PATH | 路径越界、非法字符、非法 UTF-8 | 路径不合法，操作已取消。 |
| RESERVED_NAME | 名称是 Windows 保留字 | 这个名称在 Windows 中不可用，请换一个。 |
| NAME_CONFLICT | 同名文件或目录已存在 | 已存在同名项目。 |
| NOT_FOUND | 页、节点、资源不存在 | 目标不存在，可能已被移动或删除。 |
| ALREADY_EXISTS | 工作区已初始化 | 这个文件夹已经是素笺工作区。 |
| IO_ERROR | 读写失败 | 读写文件失败，请检查磁盘空间与权限。 |
| DB_ERROR | SQLite 故障 | 索引出现故障，正在尝试重建。 |
| PARSE_ERROR | Markdown/frontmatter 解析失败 | 这个文件的格式无法解析。 |
| INVALID_FRONTMATTER | frontmatter 缺字段或非法 | 页面信息不完整，需要修复后才能编辑。 |
| ASSET_NOT_FOUND | 引用的资源文件缺失 | 找不到引用的文件。 |
| ASSET_TOO_LARGE | 图片超过 20MB | 图片太大，请压缩后再插入。 |
| UNSUPPORTED_FORMAT | 图片类型不支持 | 只支持 PNG、JPG、GIF、WebP。 |
| CONFLICT_EXTERNAL_CHANGE | 磁盘内容被外部修改 | 文件已在磁盘上被修改。 |
| TRASH_ENTRY_MISSING | 回收站条目损坏 | 这个回收站条目已损坏，无法恢复。 |
| EXPORT_FAILED | 导出失败 | 导出未完成，请检查目标文件夹。 |
| INTERNAL | 兜底 | 出现未预期的错误，请复制详情反馈。 |

### 7.6 命名与注释

- 文件：kebab-case.ts；组件：PascalCase.tsx；Rust：snake_case.rs。
- 变量与函数：camelCase；类型与组件：PascalCase；常量：UPPER_SNAKE_CASE。
- 避免缩写，允许 id、ui、ipc、url、html、api。
- 注释与文档注释一律英文；仅解释「为什么」，不复述代码。
- 不留 TODO / FIXME / 占位实现。未实现的功能直接不写入口。
- 提交信息英文祈使句，例如 add workspace init; 一个里程碑一个分支，例如 feat/m3-index。
- 不提交调试用的 console.log；调试日志用 src/lib/log.ts，生产构建移除。

### 7.7 测试

- Rust：sanitize（中文、保留字、冲突、长度）、frontmatter（缺字段、未知字段、非法 YAML）、原子写、索引重建、回收站恢复、导出的路径重写。
- 前端 Vitest：Markdown 往返语料、大纲提取、模糊匹配、资源路径解析与改写。
- 测试使用临时目录，不触碰真实用户数据；测试后清理。
- 不追求覆盖率数字；存储不变量必须有测试。

### 7.8 日志

- 使用 tauri-plugin-log 建立应用级日志（LogDir，文件名 sujian），再用 WorkspaceLogger 包装：log::info 及以上同时写入当前工作区的 .sujian/logs/sujian-YYYY-MM-DD.log。工作区切换后自动跟随新根目录，切换前仍写旧工作区。
- 工作区日志保留 7 天：打开工作区、打开日志目录及每 6 小时首次写日志时清理过期文件，不按大小滚动。
- 记录启动版本与配置目录、工作区打开/恢复、备份与导出结果、后台索引重建失败、退出请求等；错误写 warn，不记录正文、标签内容、图片二进制或密码。
- 开发模式同时输出到 stdout；release 只写文件。设置「关于」页提供「打开日志目录」，调用 open_log_dir 在资源管理器中定位。

## 8. 性能预算

参考机：i5-8250U / 8GB / SATA SSD / Windows 11 / WebView2 已安装 / release 构建 / 500 页、约 5MB 的工作区。每项取 5 次中位数。

| 指标 | 预算 | 测量方式 |
| --- | --- | --- |
| 冷启动到可输入 | < 2s | 进程创建 → 编辑器接收第一次按键（performance.mark 打点） |
| 二次启动到可输入 | < 1.2s | 同上，WebView2 已预热 |
| 首屏 JS（gzip） | ≤ 600KB | 构建产物中入口链路 chunk 之和 |
| 首屏 CSS（gzip） | ≤ 80KB | 构建产物 |
| 首屏是否含大块 | 0 | dist 中不得出现 excalidraw 或 mind-elixir 在入口 chunk |
| 1 万字连续输入 | p95 帧 < 16ms，无 > 50ms 长任务 | DevTools Performance 录制 60s |
| 序列化 1 万字 | < 20ms | performance.measure |
| 单次保存 100KB | < 50ms | Rust 侧计时日志 |
| 打开 500 页工作区（索引可用） | < 800ms | 打点 workspace_open 返回 |
| 全量重建 500 页 | < 5s | 打点 index_rebuild |
| 笔记本/分区切换、页面列表滚动 | < 100ms | 交互到下一帧 |
| 搜索（FTS，1 字起） | < 200ms | 输入到结果渲染 |
| 空闲内存（20 页签） | < 350MB | 任务管理器工作集 |
| 安装包 | < 40MB | NSIS 产物 |

### 8.1 测量约定

- 打点名称固定：sujian:boot、sujian:tree-ready、sujian:editor-ready、sujian:search-done、sujian:save-done。
- 开发构建把打点写入 console 与日志；release 仅在设置中开启「性能日志」时记录。
- 首屏包体在 M11 用构建产物清单核对，不凭感觉。
- 任何预算不达标必须在该里程碑的结束报告里写明实测值与原因，禁止用「以后优化」带过。

### 8.2 实现约束

- Excalidraw 与 mind-elixir 只允许出现在 blocks 目录的动态 import 中，模块顶层不得 import。
- lowlight 只注册白名单语言（bash、css、html、javascript、json、markdown、python、rust、sql、typescript、yaml、c），不注册全量。
- 页面列表不做虚拟滚动；React.memo + content-visibility: auto；单分区页面超过 2000 时再评估方案并写 ADR。
- 搜索输入防抖 100ms，并用活动查询键丢弃过期分页结果。
- 保存按页单飞：同页同时只有一个保存请求；新内容在完成后合并保存。
- 图片 Blob 缓存上限 50MB，LRU 淘汰并 revoke。
- 启动时先渲染磁盘导航与页面列表，索引增量同步在后台进行，不阻塞编辑器可用。
- 编辑器内容不进入 React 状态；击键不触发 store 更新，只有脏标记变化才通知。
- 大纲提取在编辑器更新后 200ms 防抖进行，滚动高亮用 IntersectionObserver，不在 scroll 中同步布局。

## 9. UI 文案与语言

- 界面文案一律简体中文；代码标识符、注释、日志、提交信息一律英文。
- 所有文案集中在 src/locales/zh-CN.ts，扁平 key，例如 tree.newPage；组件通过 t("tree.newPage") 读取。
- 不引入 i18n 框架，不写复数规则；未来多语言时替换该模块即可。
- 标点使用中文全角；快捷键、路径、代码使用半角；中英文之间加空格。
- 日期显示统一三态：今天显示「今天 14:32」，今年显示「3月5日 14:32」，跨年显示「2025年3月5日 14:32」；页面顶部、属性面板、历史面板与回收站共用 `formatTimestamp`。
- 窗口标题：<页标题> - 素笺；未打开页时为 素笺。
- 错误文案结构：现象 → 原因（可无）→ 下一步动作。
- 禁止中英混排的按钮（如 OK、Cancel），使用「确定」「取消」。
- emoji 只用于用户自选的笔记本/分区图标；其他位置用 lucide 图标。
- aria-label、tooltip、空状态、确认文案同样遵守中文规范。

## 10. 验收与文档维护

### 10.1 v0.1 手工验收脚本

1. 首次启动选择空文件夹，生成 .sujian 与 workspace.json；重启自动打开。
2. 新建笔记本、分区、页；F2 改名；页文件名随标题清洗；重名得到「(2)」。
3. 输入中文、英文、列表、任务、引用、代码块、表格、图片、分割线；保存后用 VS Code 打开仍是合法 Markdown。
4. 粘贴 5MB 图片，落盘到 assets，重开工作区仍显示。
5. 插入脑图与画板，编辑后重开内容一致；首屏网络面板不加载对应 chunk。
6. 连续输入 1 万字，无可感卡顿；Ctrl+S 后状态显示已保存。
7. 用外部编辑器修改当前页并保存，回到素笺触发冲突提示，三个选项行为正确。
8. 删除页，回收站显示条目、原位置与删除时间；还原到原位置，恢复后图片与脑图仍可用；彻底删除与清空需输入「删除」。
9. 修改正文并保存，点击历史面板「创建快照」后版本可见；可预览、与当前对比并恢复，恢复前自动备份当前内容。等待 5 分钟后自动保存也应产生快照。
10. Ctrl+Shift+F 搜索中英文、1 字与多字关键词均能命中；标题命中排在正文命中之前，正文命中按修改时间倒序；点击结果能打开并定位，命中词高亮 2 秒；笔记本/分区/标签筛选与「仅标题」生效。
11. 右键页面分别导出 Markdown、HTML：Markdown 包用 Typora 打开图片正常，HTML 双击用浏览器打开时样式与图片完整；PDF 选择「另存为 PDF」后页数与分页正常。
12. 删除 index.db 后重启，索引自动重建，搜索正常。
13. 切换深浅主题并重启，选择保留。
14. 构建 NSIS 安装包，在干净 Windows 上双击安装（无需管理员，可改目录），启动、新建笔记正常；卸载后用户工作区与 .md 文件仍在。
15. 页面顶部、属性面板、历史面板与回收站的时间格式一致：今天显示「今天 14:32」，今年显示「3月5日 14:32」，跨年显示「2025年3月5日 14:32」。
16. Ctrl+K 打开快速切换，最近访问与最近修改各 10 条，输入标题、路径或拼音首字母均可过滤，Enter 打开。
17. 右栏大纲列出 H1–H4，滚动时当前标题高亮，点击平滑滚动，父级可折叠。
18. 设置 → 备份与恢复：导出 zip 后，在另一台机器选择空文件夹恢复，笔记、图片、脑图与画板一致；目标非空时被拒绝，确认框取消不写入。
19. 设置 → 关于：版本、标识、工作区/数据/日志目录正确；「打开日志目录」能定位 .sujian/logs；未签名说明与「检查更新」禁用状态可见。

### 10.2 完成定义

一个里程碑只有同时满足以下条件才算完成：

- pnpm typecheck 与 pnpm build 通过；Rust 改动通过 cargo check、cargo clippy -- -D warnings、cargo test。
- 没有新增未批准依赖，没有修改存储格式（或已同步更新本文件与 ADR）。
- 没有 any、没有 TODO/FIXME、没有占位实现。
- 对应性能预算有实测数据。
- 文档已更新：本文件相关章节、ROADMAP 勾选。

### 10.3 文档维护

- 行为变更先改本文件，再改代码；同一提交内完成。
- 偏离契约的实现必须写 docs/adr/NNNN-title.md，包含背景、决定、影响、回滚方式。
- ROADMAP 的勾选只在用户确认验收后打勾。
- 本文件的章节编号被其他文档引用，重排章节时必须同步引用。

