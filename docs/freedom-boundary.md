# Freedom boundary: guardrails, defaults, escapes

The plugin may hard-block an action only when the action is **irreversible** or would
**silently corrupt the shared source of truth** (the book). Every hard gate must have an
explicit, cheap escape. Everything else is a default or a hint, never a gate.

This is the line between "prevent a mistake that becomes a bigger problem later" and
"restrict what the agent is allowed to do". The first is legitimate; the second is not.

## Class 1 — hard gates (allowed)

| Gate | Damage it prevents | Escape |
|---|---|---|
| Parent completion requires every child's text read | marking a parent done without its guidance ever being read | read the unread child's text (one visit); no completion of the child required |
| Boundary stop (auto-advance cannot enter a loaded subtree) | completing a step drifting into another task's tree | explicit `plan_goto` / cursor activation |
| Book is read-only through the plugin | silent edits to the shared method source | edit the file and commit (git), then `plan_refresh` |
| id / uniqueness / no-colon validation | ambiguous addressing, silent overwrites | fix the id or `plan_reset` |
| Atomic snapshot writes (tmp+rename), archive on reset | truncated DB/JSON, lost work | archive file / DB archive table |
| No network | privacy / surprise upload | none by design |

A gate without a working escape is a defect, not a feature (D1 was exactly that).

## Class 2 — defaults and hints (not gates)

Windowed view, `next` hint, budget/round reminders, adoption reminder, `plan_status`-first
protocol, doctor warnings, panel layout. They inform; they never refuse.

## Class 3 — escapes (must exist and be tested)

`plan_reset` (archived), reading a child before completing its parent, cursor `shelve`/`activate`,
`plan_inherit --force`, direct file + git for the book.

## Applied to the round-1 dogfood defects

- **D1**: `plan_load` was an irreversible change to the tree (permanent child) while the
  completion gate demanded *completion* of that child. Fix (2026-12-04): the gate now only
  requires the child's **text to have been read** — visit the loaded root once and the parent
  can complete; no unload and no substitute for work. `done` stays a real mark; it is simply
  not what the gate protects.
- **D2**: `plan_cursor shelve` of the last cursor rendered 46 KB. That was an accident, not a
  guard. Fix: one-line confirmation; no render when no cursor is active.
- **D3**: done-only completion forced "N/A" steps to lie or block forever. Fix: with a
  read-based gate, reading an N/A step's text is enough; no skip mark is needed, and the
  step can stay undone without lying.
- **D4**: view size (~9–10k chars with imported books) is a cost, not a gate; current-node text
  is not clipped by design. No hard cap for now; revisit with real cost data.

## Checklist for every new restriction

1. What irreversible damage does it prevent? If none → make it a default/hint.
2. What does it take away? State it in one line in the docs.
3. What is the escape? It must be a tool or a documented manual path.
4. Is there a test that the escape works? If not, the gate is not done.
