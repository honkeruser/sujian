# AGENTS.md

本文件是素笺（sujian）仓库的协作约定，面向所有参与本项目的 AI 助手与工程师。动手前必须完整阅读。

## 项目是什么

素笺是一个 Windows 本地优先的 Markdown 笔记应用：Tauri 2 + React 18.3 + TypeScript + SQLite，笔记以 .md 文件保存在用户选择的工作区里。当前处于文档阶段，尚未开始写业务代码。

## 动手前必读

1. docs/PROJECT.md：产品、存储契约、交互、代码规范、性能预算。第 5 章「数据存储模型」和第 8 章「性能预算」是硬约束。
2. docs/ROADMAP.md：找到当前里程碑与验收标准，只做这一个。
3. 本文件：工作方式与交付格式。

## 硬性规则

1. **一次只做一个里程碑，做完停下。** 开始前说明要做哪个里程碑；完成后停止，等待验收，不自行进入下一个。
2. **不引入未经确认的新依赖。** package.json、Cargo.toml 中的任何新增、升级、替换，都必须先获得项目所有者确认，并同步更新 PROJECT.md 第 3 章。不使用未在清单中的包「顺手」解决问题。
3. **不改动数据存储格式。** 工作区布局、workspace.json / notebook.json / section.json、frontmatter 字段、自定义 fence、assets 路径、index.db schema、history 与 trash 布局，一律以 PROJECT.md 第 5 章为准。确需变更：先改文档并取得确认，再写迁移与 ADR，不得在功能提交中夹带。
4. **完成后必须通过 pnpm typecheck 与 pnpm build。** Rust 有改动时还必须通过 cargo check、cargo clippy -- -D warnings、cargo test。任何一项失败都不算完成，不得用「本地没问题」带过。
5. **每次结束输出：改了哪些文件、为什么、遗留问题。** 使用下面的固定格式，未做的验证要如实说明。
6. **不要写 TODO 占位实现交付。** 不留 TODO、FIXME、空函数、假数据、注释掉的代码；功能没做完就不提交该部分。
7. **不要执行 git commit、git push、创建 PR 或修改远程状态**，除非用户明确要求。

## 实施约束

- TypeScript strict，禁止 any，禁止非空断言（PROJECT.md 7.1）。
- 文件读写只在 Rust 侧；前端不得启用或调用 fs 插件，不得自己拼路径。
- 所有破坏性操作必须有二次确认（PROJECT.md 6.2）。
- 中文路径、Windows 保留字、长路径、emoji 名称必须有测试。
- 首屏 JS 不得包含 Excalidraw 与 mind-elixir。
- UI 文案简体中文，代码标识符与注释英文；文案进 src/locales/zh-CN.ts。
- 不把正文写入日志，不上传任何用户数据，不发网络请求。

## 允许使用的命令

```bash
pnpm install
pnpm dev
pnpm typecheck
pnpm build
pnpm lint
pnpm test
pnpm tauri dev
pnpm tauri build
cargo check --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
```

以上命令在 M1 建立 package.json 脚本后生效；在那之前不要自行初始化脚手架或安装依赖。

## 结束输出格式

```
改动文件
- path：一句话说明改了什么

为什么
- 对应 PROJECT.md 章节 / ROADMAP 里程碑；关键取舍

验证结果
- pnpm typecheck：通过/失败（贴关键错误）
- pnpm build：通过/失败
- cargo check / clippy / test：通过/失败/未运行及原因
- 手工验证：做了什么、观察到什么

遗留问题
- 未完成项、已知限制、需要确认的决策；没有就写「无」
```

## 完成定义（DoD）

- 当前里程碑的验收标准全部满足。
- typecheck、build、cargo 检查全部通过。
- 没有新增未批准依赖，没有改存储格式，没有 any，没有 TODO。
- 性能相关改动附实测数据。
- 文档已同步：PROJECT.md 对应章节、ROADMAP 由用户确认后再勾选。
- 结束输出完整，遗留问题写清楚。

## 禁止事项

- 不初始化与当前里程碑无关的脚手架。
- 不删除或重写用户工作区中的 .md 文件，除非是明确要求的存储操作且经过确认。
- 不静默覆盖外部修改，不跳过二次确认。
- 不把正文写进 SQLite，不让 index.db 成为事实源。
- 不使用 any、@ts-ignore、unwrap、expect 规避错误。
- 不提交调试日志、临时文件、密钥、个人路径。
- 不修改本文规则本身；如需调整，先与项目所有者确认。

