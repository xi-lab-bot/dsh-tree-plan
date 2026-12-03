# Quickstart

Five minutes from zero to a working tree.

## 1. Install

```bash
dsh plugin --profile <your-profile> add dsh-tree-plan
```

Until the package is published, install the checkout instead:

```bash
dsh plugin --profile <your-profile> add /path/to/dsh-tree-plan
```

## 2. Create a book

```bash
mkdir -p ~/.dsh/tree-book/trees
cp examples/books/*.json ~/.dsh/tree-book/trees/
```

`root.json` is the session scaffold, loaded when a session starts. The other files (`requirements`, `planning`, `verification`, `tdd`, `debugging`, `code-review`) are guidance loaded on demand. Version the folder with git if you want history; the plugin only reads it.

## 3. Start a session and look

Call `plan_status`. You should see the root tree with the first node under the cursor (the `[id]` in brackets is what tools accept):

```
Tree: root (root)
[r] Session root ◀ current
[r1] Understand the request
...
Children:
  - [r1] Understand the request
  - [r2] Explore the environment
```

## 4. Complete steps

Complete the node under the cursor:

```
plan_complete
```

The cursor moves to the next step. When a chain is ready (children first, then the parent), do it in one round:

```
plan_complete nodes: ["r1-1", "r1-2", "r1-3", "r1"]
```

A parent can only complete after all its children are done and it has been shown in a view. If a step is missing or ambiguous, `plan_goto <id>` first; do not skip.

## 5. Load a reusable subtree

When the task turns into software work:

```
plan_load tree: "requirements"
```

This attaches the subtree under the cursor node; its root becomes a task boundary, so the cursor never silently walks into it from another branch. Load `planning`, `verification` or another book the same way when the work changes shape.

## 6. Know what state means

- The tree is **in memory**, for this session only. A restart starts a fresh root.
- The book is **read-only** at runtime. To change reusable guidance, edit the JSON and commit it like code.
- `plan_cursor` gives you parallel branches: one active cursor at a time, others shelved.
- `DSH_TREE_ALLOW_COMPLETE_UNEXPANDED=1` is the only escape hatch; it relaxes the "parent must be expanded" rule. Leave it off unless you are automating.

Next: [cookbook](cookbook.md) for writing books that agents actually follow.
