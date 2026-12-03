# Starter books

Each file is a tree of guidance. They are digests of widely used skills, not
copies - see [`docs/sources.md`](../docs/sources.md) for sources and what was
kept or dropped.

| File | When it helps |
|---|---|
| `root.json` | Always: the session scaffold (understand → explore → align → load). Required by the plugin. |
| `requirements.json` | Turning a request into an agreed, testable requirement. |
| `planning.json` | Breaking work into small steps with checkpoints. |
| `verification.json` | Before claiming something is done. |
| `tdd.json` | Writing behavior test-first. |
| `debugging.json` | A failure that needs a stable reproduction and a root cause. |
| `code-review.json` | Reviewing a diff or responding to review. |

## Use

```bash
mkdir -p ~/.dsh/tree-book/trees
cp examples/books/*.json ~/.dsh/tree-book/trees/
```

Start a session, call `plan_status`, then `plan_load tree: "requirements"` when
that shape of work begins. A tree is loaded into one session's memory; nothing
is written back.

## Adapt

Copy, rename the tree `id`, edit the text. A node with `children` is a step; a
node with only `text` is a hint. Keep project facts (models, paths, versions,
names, acceptance numbers) in that project's docs, not here.
