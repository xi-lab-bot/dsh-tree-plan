# 快速开始

五分钟从零到一棵能用的树。

## 1. 安装

```bash
dsh plugin --profile <你的 profile> add dsh-tree-plan
```

npm 包发布前，先装本地目录：

```bash
dsh plugin --profile <你的 profile> add /path/to/dsh-tree-plan
```

## 2. 准备书

```bash
mkdir -p ~/.dsh/tree-book/trees
cp examples/books/*.json ~/.dsh/tree-book/trees/
```

`root.json` 是会话骨架，启动时载入；其余（`requirements`、`planning`、`verification`、`tdd`、`debugging`、`code-review`）是按需加载的指引。书文件夹建议用 Git 管理，但插件只读。

## 3. 启动会话，看一眼

调用 `plan_status`。方括号里的 `[id]` 就是工具认的节点 id：

```
Tree: root (root)
[r] 会话根 ◀ current
[r1] 理解用户请求
...
```

## 4. 完成步骤

完成游标所在节点：

```
plan_complete
```

游标自动前进。一串就绪时（子节点先完、父节点最后），一次批量：

```
plan_complete nodes: ["r1-1", "r1-2", "r1-3", "r1"]
```

父节点必须子节点全部完成、且该节点在视图里展开过，才允许完成。不确定位置就 `plan_goto <id>`，不要跳步。

## 5. 载入子树

任务进入写软件阶段时：

```
plan_load tree: "requirements"
```

子树挂在游标节点下，根成为任务边界，游标不会从别的分支悄悄走进去。工作形态变化时，按需载入 `planning`、`verification` 等其它书。

## 6. 状态怎么理解

- 树只在**内存**里，会话结束即失；重启是新的根。
- 书在运行时**只读**；要改通用指引，改 JSON 并像代码一样提交。
- `plan_cursor` 提供并行分支：同时只有一个活动游标，其余搁置。
- `DSH_TREE_ALLOW_COMPLETE_UNEXPANDED=1` 是唯一例外开关，放宽“父节点必须展开”的规则；除非做自动化，别开。

下一步： [cookbook.zh.md](cookbook.zh.md)，讲怎么写一本 Agent 真会照着做的书。
