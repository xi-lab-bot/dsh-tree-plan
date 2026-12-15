# dsh-tree-plan（中文）

给 [DSH](https://github.com/deepseek-ai/dsh)（DeepSeek Harness）的**树状执行计划**插件。

它把“待办清单”换成“一棵带指引的树”：每个节点写清这一步怎么做，可以带子步骤或可复用子树；Agent 用工具把节点标记完成，游标自动前进。指引在需要的那一步才出现，而不是会话开头塞一大段提示词。

## 为什么

长会话的失败很固定：跳过了需求对齐、忘了验收标准、每次重新发明方法。SKILL/提示词要么一直挂着（费上下文），要么靠模型自觉回忆（不可靠）。树把指引变成**位置相关**的：当前节点正文在上下文里，同级可见，完成是一个工具调用。

## 状态

早期可用。核心刻意很小：

- 每个会话一棵树，**以内存为主**（计划是工作辅助，不是文档），完成状态与游标有会话快照以便重载恢复；
- 节点可以有子节点；有子节点是“步骤”，叶子是“指引”；
- 完成支持单个与批量（叶子 → 父节点），游标自动前进；
- 多游标（新建/激活/搁置/删除）用于并行分支；
- 可复用子树从 Git 管理的**书**（`~/.dsh/tree-book/trees/*.json`）按需载入；
- 协议文本作为一段静态 system prompt，视图只作为工具结果出现在末尾，尽量少破坏缓存。

内置提醒：书文件在磁盘上变更时，在下一个步边界给一条提示（只提示不阻断，可在 `step`/`tool` 点扩展）。未实现：可执行钩子、写回、条件文本、受控文档、压缩联动（见 `docs/design.md`）。

## 安装

```bash
dsh plugin --profile <你的 profile> add dsh-tree-plan
# npm 发布前，用本地目录：
dsh plugin --profile <你的 profile> add /path/to/dsh-tree-plan
```

## 书

```
~/.dsh/tree-book/
└─ trees/
   ├─ root.json          # 会话骨架，启动时载入（必需）
   ├─ requirements.json  # 按需加载的指引
   ├─ planning.json
   ├─ verification.json
   └─ ...
```

`examples/books/` 里是起始书，复制到 `~/.dsh/tree-book/trees/` 即可。它们是从广泛使用的 SKILL 消化来的英文版，消化来源见 [`docs/sources.md`](docs/sources.md)。书的文件夹建议用 Git 管理；插件运行时只读。

## 工具

| 工具 | 作用 |
| --- | --- |
| `plan_status` | 查看树视图（路径、当前节点正文、同级、子节点标题） |
| `plan_complete` | 完成当前游标节点；支持 `nodes` 批量 |
| `plan_goto` | 移动游标，不改完成状态 |
| `plan_cursor` | 多游标：new/delete/activate/shelve |
| `plan_load` | 无参数列出书树；给 tree 时从书载入子树，根成为任务边界 |
| `plan_refresh` | 从书重读标题/正文，保留结构与完成状态 |
| `plan_reset` | 丢弃本会话计划，从书重建根计划 |

## 配置

| 变量 | 默认 | 含义 |
| --- | --- | --- |
| `DSH_TREE_BOOK` | `~/.dsh/tree-book` | 书的位置 |
| `DSH_TREE_VIEW_BUDGET` | `4200` | 视图里同级正文的字符上限；当前节点永不裁剪 |
| `DSH_TREE_HOOKS` | 开 | `0` 关闭内置提醒钩子 |
| `DSH_TREE_HOOK_COOLDOWN_STEPS` | `20` | 同一提醒重复的最小步数间隔 |
| `DSH_TREE_STORE` | `sqlite` | `json` 强制使用 JSON 快照回退 |

## 隐私

**插件不发起任何网络请求**：无遥测、无更新检查、无自动反馈。诊断包由 `tree-plan doctor` 在本地生成，由用户自己检查后提交到 GitHub issue。

## 文档

- [docs/quickstart.zh.md](docs/quickstart.zh.md) — 五分钟上手
- [docs/cookbook.zh.md](docs/cookbook.zh.md) — 怎么写一本 Agent 真会照做的书
- [docs/concepts.md](docs/concepts.md)、[docs/boundaries.md](docs/boundaries.md)

## 开发

```bash
npm test
```

## License

MIT

## 兼容性

- **DSH**：在 `0.2.2-rc.1` 上实测。插件只使用公开接口（`tools`、`systemPrompt`、`agent/pre-step`、`webServer`、客户端 `sidebarRightTabs`/`slots`）。rc.2–rc.5 的会话层已知一致，但未逐一启动验证。
- **Node**：`>=22.19.0`。
- **界面**：侧栏面板是 web 平台客户端包；CLI/headless 只有工具，没有面板。

## 书的来源与许可

`examples/books/` 中：

- `root` 为本插件自写（会话必需的脚手架）；
- `requirements`、`planning`、`tdd`、`verification`、`debugging`、`code-review` 是 [obra/superpowers](https://github.com/obra/superpowers) v6.1.1（MIT）的**摘要**，不是原文；
- 中文变体是同一节点的 `title_zh`/`text_zh`。

具体来源与版本见 [`docs/sources.md`](docs/sources.md)。仓库内容均为 MIT，除非文件另行注明。

## 常见问题

- **装好后侧栏没有 Tree Plan**：刷新页面一次（客户端包在页面加载时注册）；标签存在但为空时，先调用 `plan_status`。
- **`No tree "x" in the book`**：书在 `~/.dsh/tree-book/trees/`；可从 `examples/books/` 复制，或设置 `DSH_TREE_BOOK`；报错会列出可加载的树。
- **书 JSON 坏了**：`plan_load` 会报 `is not valid JSON` / `invalid shape` 并给出文件路径；运行 `npm run doctor` 一次看全。
- **fork 没有自动继承**：只有 seeded 会话、且继承前缀与快照的消息 id 指纹匹配时才继承；普通重启从空计划开始（事件读取接口不可用时自动继承不运行，不会猜测）。
- **计划存在哪**：内存中；重载时从会话快照恢复（默认 SQLite `~/.dsh/tree-plan/tree-plan.db`，JSON 模式为 `~/.dsh/tree-plan/sessions/<会话>.json`，可用 `DSH_TREE_STATE_DIR` 覆盖）。它是缓存不是文档，`plan_reset` 会丢弃并把旧快照存成 `.old`。
