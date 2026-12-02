# ADR 0002：脑图块的依赖版本、缩略缓存与复制策略

- 状态：已接受
- 日期：2026-12-02
- 相关：PROJECT.md §3.2、§4.4、§5.8、§5.9、§8.1

## 背景

M7 要求脑图块首屏不加载编辑器、正文只存 fence、卡片能显示缩略图，并且复制整块或跨页粘贴时不共享可变资产。PROJECT.md 原先把 mind-elixir 写成 4.9.x，但实际批准并锁定的版本是 4.5.2；同时原文档只描述了 JSON 资产，没有约定缩略图缓存与深拷贝命令。

## 决策

1. 使用已锁定的 mind-elixir 4.5.2，不做版本升级。编辑器通过 `src/blocks/mindmap/MindmapEditor.tsx` 内的动态 `import("mind-elixir")` 加载；Rollup 自动拆出独立的 `MindElixir-*.js` chunk，入口 HTML 不预加载该 chunk。
2. 脑图文件仍为 `{"version":1,"kind":"mindmap","updated":ISO8601,"title","data":...}`。卡片需要的缩略图由编辑器在保存前调用 `exportSvg(true)` 生成，随 `mindmap_save` 的 `thumbnailSvg` 参数交给 Rust，写入与 JSON 同 stem 的 `.svg`。SVG 只做字符串级校验（开头为 `<svg` 或 `<?xml`、不超过 5MB），失败静默跳过，不阻断 JSON 保存。
3. `mindmap_load` 一并返回 `thumbnailSvg`、`mtimeMs`、`nodeCount`，卡片挂载时读取一次；编辑器保存成功后通过前端事件把缓存属性写回当前文档节点，不写入 Markdown。
4. 新增 `mindmap_duplicate(sourceFile, targetPageId)`：复制 JSON 到目标页的新 ULID 路径，并复制可选 SVG。复制整块时写入纯文本 fence；粘贴到当前页时先深拷贝再插入节点，因此同页复制也会得到独立资产。
5. fence 的未知键在解析时保留，写回时按字母序追加在 `file`、`title` 之后。非法 JSON、缺失 file 或路径不匹配的 fence 降级为普通代码块原样保留，用户可在源码模式修正后恢复；v0.1 不实现独立的 invalid 节点、选择文件或修复面板。文件缺失的卡片只提供「重新创建」。

## 后果

- 文档中的 mind-elixir 版本与锁文件一致，但升级到 4.9.x 需要重新验证 API 与样式。
- 每页 assets 目录会多出同 stem 的 SVG 缓存；删除块仍不删除资产，孤儿文件留给后续清理策略。
- `pnpm build` 必须保留入口 chunk 与 `MindElixir-*.js` 分离；若未来引入静态 import，首屏预算验收会失败。
- 跨页粘贴依赖 `mindmap_duplicate` 的写锁与路径校验；源文件缺失时粘贴报错且不插入半成品节点。
