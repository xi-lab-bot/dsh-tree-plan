# Cookbook

Patterns that make trees follow the work instead of decorating it.

## Anatomy of a node

```json
{
  "id": "need",
  "title": "Deepen the requirement",
  "text": "Restate the goal, the user, the scenario and acceptance in your own words and get them confirmed. If the user is unsure, ask a few questions that change the plan — one at a time.",
  "children": [
    { "id": "need-restate", "title": "Restate and confirm", "text": "..." }
  ]
}
```

- `id` — unique in the tree, no colon. Tools accept ids, never titles.
- `title` — short label shown in views; may repeat across branches.
- `text` — the guidance for that step. It is what the agent reads at the moment of doing, so write it as an instruction, not a description.
- `children` — optional. A node with children is a step; a leaf is guidance that completes in one action.

## Writing guidance that gets followed

1. **One decision per node.** If a node contains "and", it is probably two nodes.
2. **State the done condition.** "Restate the goal and get it confirmed" beats "think about the goal".
3. **Name the failure you are preventing.** "Do not propose a solution before the user confirms the goal" is actionable; "be careful" is not.
4. **Keep it short.** Aim for 1–3 sentences of instruction. If a step needs a page, it is a subtree.
5. **No project facts.** Models, paths, versions, customer names, internal links: these belong in project docs. A book is reusable across projects by design.

## Batch completion

Complete a chain in one call, always leaf → parent:

```
plan_complete nodes: ["need-restate", "need-ask", "need-doc", "need"]
```

Rules enforced: every step must be the current cursor node, the parent's children must all be done, and the parent must have appeared in a view (children were shown). If the batch fails nothing is saved.

## Loading subtrees

Load when the work changes shape, not at session start:

```
plan_load tree: "requirements"        # under the active cursor node
plan_load tree: "verification" parent: "r3"
```

The loaded root becomes a **boundary**: auto-advance stops there, so one task can never silently walk into another. Complete the boundary node explicitly when the subtree is done.

## Parallel branches

```
plan_cursor action: "new" node: "r3"      # create a shelved cursor
plan_cursor action: "activate" cursor: "c2"
plan_goto node: "r3-2"
```

Only one cursor is active at a time; `plan_status` renders the others at the bottom. Use this for genuine parallel work, not as a way to skip steps.

## Common mistakes

| Symptom | Cause | Fix |
| --- | --- | --- |
| `Children not done` | completing a parent early | finish children, then the parent |
| `Node not expanded` | parent never shown in a view | `plan_status` or `plan_goto` it first |
| `Tree was already loaded in this session` | loading the same book tree twice | use the existing subtree |
| Cursor jumps somewhere unexpected | boundary completion stopped on a task root | `plan_goto` back to the intended node |
| Agent ignores the plan | guidance is descriptive or too long | rewrite as imperative, one decision per node |

## Editing the book

The plugin reads the book, never writes it. Edit JSON, run `plan_status` in a new session to see it, and commit the change. Keep the book's history clean: it is code, not a scratchpad.
