# ADR 0003：画板块的 Excalidraw 接入、资源路径与缩略缓存

- 状态：已接受
- 日期：2026-12-02
- 相关：PROJECT.md §3.2、§3.5、§4.4、§5.8、§5.9、§8.1

## 背景

M8 要求画板块首屏不加载 Excalidraw、正文只保存 `sujian:draw` fence、卡片显示 SVG 缩略图，并在全屏浮层中编辑原生 `.excalidraw` 场景。Excalidraw 0.18+ 要求 React 19，而项目锁定 React 18.3；因此必须使用 0.17.6，并解决该版本的 UMD 预构建包在 Vite/Tauri 下的资源加载问题。

## 决策

1. 画布组件 `src/blocks/draw/DrawCanvas.tsx` 使用 `React.lazy` + 动态 `import("@excalidraw/excalidraw")`；`DrawBlock`、`DrawEditor` 与 markdown codec 的模块顶层不导入 Excalidraw。卡片态只读取 `draw_load` 返回的缩略图字符串，不启动运行时。
2. 0.17.6 的 `main.js` 读取 `process.env.IS_PREACT` 与 `process.env.NODE_ENV` 选择 UMD 文件。Vite 通过 `define` 将二者替换为常量；动态 import 前设置 `window.EXCALIDRAW_ASSET_PATH = "./excalidraw-assets/"`（Tauri custom protocol 下不能用根路径 `/`）。字体、locale 与 vendor chunk 从 `public/excalidraw-assets/` 随构建发布。
3. 画板文件为 Excalidraw 原生场景，路径固定为 `assets/<pageId>/draw-<ulid>.excalidraw`，场景上限 64MB。Rust 端 `draw_save` 校验 pageId 与文件名 stem，先原子写场景，再写同 stem 的 `.svg` 缩略图；`draw_load` 返回场景、标题、更新时间、图形数与缩略图，文件缺失返回 `ASSET_NOT_FOUND`。
4. 新建画板时先以空场景调用 `draw_save` 取得文件路径，再插入 `drawBlock` 节点并打开浮层；浮层通过 `isNew` 弹出模板选择，模板选定后立即落盘，避免未挂载即关闭导致文件丢失。模板使用 `convertToExcalidrawElements` 生成，箭头绑定与文本度量由 Excalidraw 负责。
5. 画板内嵌图片在保存时通过 `image_save` 落到同页 `images/`，场景 `files` 只记录 `{id, mimeType, assetPath}`；打开时由 `image_read` 回填 dataURL。历史文件中直接内嵌 dataURL 的 `files` 仍兼容。
6. 卡片缩略图由 Excalidraw 以当前主题的画布底色导出，卡片容器再以 CSS 变量 `--bg` 统一底色；深浅色切换后重新保存会更新缩略图。

## 后果

- 入口 HTML 只引用应用主 chunk；Excalidraw 被 Rollup 拆为独立的异步 chunk，首屏不下载。若未来改成静态 import，首屏预算验收会失败。
- 升级 Excalidraw 到 0.18+ 需要同时升级 React 19，并重新验证 UMD 资源路径、`UIOptions` 与 `convertToExcalidrawElements` 的类型变化。
- `public/excalidraw-assets/` 是构建产物的一部分，打包时必须随安装包发布；缺失时编辑器仍可加载 JS，但字体与部分语言资源会回退到远程地址。
- 不 fork Excalidraw，也不在项目内维护 worker；0.17.6 生产包不创建 `new Worker`，Vite 的 define 已足够。
- 删除画板块不删除 `.excalidraw` 与图片资产，孤儿清理留待后续里程碑。

## 验证

- `pnpm typecheck`、`pnpm build` 通过；构建输出中入口为 `index-*.js`，Excalidraw 位于独立的异步 chunk，`dist/index.html` 未引用该 chunk。
- `pnpm test` 通过；`cargo test` 覆盖画板保存/读取与路径逃逸拒绝。
