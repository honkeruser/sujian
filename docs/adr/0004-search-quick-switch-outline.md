# ADR 0004：全局搜索、快速切换、大纲与结果定位

- 状态：已接受
- 日期：2026-12-02
- 相关：PROJECT.md §2.1、§2.3、§3.2、§3.5、§4.4、§5.10、§6.1、§6.3、§8.2、§10.1

## 背景

v0.1 需要让 500 页工作区的「找得到」可用：Ctrl+Shift+F 全局搜索、Ctrl+K 快速切换、右栏大纲，以及点击搜索结果后打开页面并滚动到首个命中。原契约按 trigram 设计索引，但 trigram 对 1–2 字中文查询不可用，必须再做文件扫描；同时现有 pages 表字段与 §5.10 的初始设计并不完全一致。本 ADR 记录实际落地方案与偏离原因。

## 决策

1. **中文全文检索采用 unicode61 + 逐字索引，不引入 trigram，也不在查询时扫描工作区。** 写入 FTS 的正文先经 segment_cjk 在每个汉字之间插入空格，查询词项走同一转换，组成「"项 目"*」形式的短语前缀。这样任意 1–4 字中文子串都能在 FTS 内命中；英文与数字保持原 token。摘要由 snippet() 从同一正文列生成，再用 compact_snippet 去掉汉字之间为分词插入的空格，避免 UI 出现「项 目 计 划」。
2. **标题命中使用 LIKE 兜底并单独排序。** FTS 只负责正文与标签；标题条件为每个词项的 p.title LIKE '%词项%'（转义 %、_、\）。结果先排标题命中，再按 bm25、最后按 updated DESC。标题过滤的「仅标题」开关走纯 LIKE 分支，不构造 FTS 表达式。
3. **index schema 升为 v3。** 表为 meta、pages、page_tags、pages_fts；pages 保存 id/path/title/notebook_rel_path/section_rel_path/created/updated/excerpt/tags_text，page_tags 保存可筛选标签，FTS 列为 page_id/title/body/tags_text，tokenize='unicode61'、prefix='1 2 3 4'。excerpt 是上限 200 字的索引摘要，来自 plain_text，只用于无正文 snippet 时的结果展示，不作为页面正文读取；这与 §5.10 早期「pages 不保存预览文本」的字面要求不同，换取标题命中与分页结果的稳定摘要。schema 版本不匹配时删除旧库并后台重建。
4. **搜索不把全文加载到渲染进程。** search 始终分页（默认 50，最大 200），只返回命中页的标题、路径、摘要与分数；前端不做全文扫描。
5. **索引生命周期。** Storage::open 只校验 schema 与 FTS 表；缺失、旧版或损坏时建立空库并置 rebuilding，由 workspace_open/workspace_create 启动后台重建；index_status、index_tags、index_rebuild 提供状态、标签与手动重建，重建进度通过 index-status 事件推送（camelCase：state/done/total/pageCount/message）。重建期间搜索返回 DB_ERROR，保存被写锁阻塞，重建完成后恢复。
6. **搜索面板交互。** Ctrl+Shift+F 打开面板；输入防抖 100ms；支持笔记本、分区、标签筛选与「仅标题」。分页加载使用活动查询键丢弃过期响应。点击结果后由前端发出 revealRequest（页码 + 词项 + nonce），PageView 在正文加载完成后调用编辑器 revealMatch，用 ProseMirror Decoration 高亮首个命中并滚动到可见区域，2 秒后自动清除；正文无命中时回到页首并短暂高亮标题。**不新增 Rust IPC**，定位完全复用现有页面打开与编辑器能力。
7. **Ctrl+K 改为快速切换，而不是命令面板。** 面板列出最近访问 10 页与最近修改 10 页，支持标题、路径与拼音首字母的子序列匹配。拼音依赖 tiny-pinyin@1.3.2，用 Pinyin.isSupported() 守卫；WebView 不支持时返回空串，标题与路径匹配仍然可用。命令面板的完整命令集不在本次范围内。
8. **右栏大纲只列 H1–H4。** 编辑器在文档更新后 200ms 提取标题，IntersectionObserver 同步当前标题；点击平滑滚动，父级可折叠。大纲只在编辑态可用。

## 后果

- pages 的字段与 §5.10 原表不同，旧 index.db 必须整体重建；删除 index.db 后启动会按 v3 重建，满足验收。依赖旧字段的代码或迁移脚本需要同步更新。
- 汉字逐字索引会让 FTS 体积略增；换取 1–2 字查询无需扫描 500 个文件。超长正文没有 200KB 截断，索引体积随正文线性增长，后续里程碑需补上限。
- snippet 在汉字之间产生的空格必须经过 compact_snippet；若绕过该函数直接展示，会出现字间空格。英文摘要不受影响。
- 外部直接新增/修改 .md 不会立即进入索引；当前只在保存、改名、移动、删除与手动重建时增量更新。启动时若索引版本与页数可用则直接使用，不做 mtime 全量比对。需要与磁盘外部修改实时一致时，应手动重建或后续补启动扫描。
- tiny-pinyin 是新增依赖，必须在 §3.2 表中保留；移除时需删除 src/features/search/pinyin.ts 的 import，并回退快速切换的拼音匹配。
- Ctrl+K 的语义从「命令面板」变为「快速切换」，§6.1 与 §6.3 已同步；若未来恢复命令面板，应另开快捷键或合并面板，不能直接覆盖当前行为。

## 回滚方式

1. 回退搜索实现：删除 src/features/search、src/stores/index-store.ts、SearchPanel/QuickSwitcher/IndexStatusBar，恢复旧 CommandPalette，并把 search 命令与 index_status/index_tags 撤销；将 INDEX_SCHEMA_VERSION 降回旧值并删除现有 index.db 触发重建。
2. 回退拼音：pnpm remove tiny-pinyin，移除 pinyin.ts，快速切换只保留标题/路径子序列匹配，并从 §3.2 删除该行。
3. 回退大纲与定位：移除 OutlinePanel 与 search-highlight 扩展，删除 PageView 的 revealRequest 分支，恢复 Inspector 原有内容。
4. 回退后必须重新运行 pnpm typecheck、pnpm build、cargo check、cargo clippy -- -D warnings、cargo test，并确认删除 index.db 后仍可重建。

## 验证

- cargo test 60 项通过，覆盖中文正文「计划」等 1–2 字子串、标题优先排序、筛选、schema 不匹配重建与 upsert 替换。
- pnpm typecheck 通过；pnpm test 通过（搜索高亮、大纲模型、Markdown 往返等）。
- 手工验收：500 页工作区输入关键词应在 200ms 内出现结果（CDP 实测 504 页时 112–162ms）；点击正文命中应滚动并高亮 2 秒；删除 index.db 重启应看到状态栏重建进度并在完成后恢复搜索。
