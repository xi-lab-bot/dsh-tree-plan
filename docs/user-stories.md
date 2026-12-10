# User stories and the requirements walk-through

- Version: 0.1 (2026-12-03)
- Status: first pass. This document did not exist before m05018; the requirements were written feature-first, not task-first.
- Companion: `requirements-and-acceptance.md` (requirements + impact map), `design.md` (mechanism), `concepts.md` (terms).

## Why user stories here

The plugin has three users, not one:

- **Agent** (an LLM run in a DSH session): reads a static protocol in the system prompt and tool results at the tail. Its scarce resources are context, rounds, and trust in guidance.
- **Principal** (the human owner): watches progress in the sidebar, controls what is released, and reads Chinese.
- **Book author** (agent + principal together): curates the reusable method that feeds every session.

A story is accepted only when its check is executable (a tool call, a test, a panel state, a screenshot).

## Stories

### Agent

**A1 — Know the current step at session start.**
As an agent starting a task, I want the plan's current step and its "done" guidance without reading a long document, so that my first action is correct.
Acceptance: if the first five steps pass without any plan tool call, one short reminder appears (fresh, forked, and reloaded sessions alike); `plan_status` then shows the path, the current node's full text and the next hint.
F2 resolved 2026-12-03, refined 2026-12-04: a behaviour-based session-start reminder (5 steps without a plan tool (configurable)) removes reliance on protocol discipline and treats forks uniformly.

**A2 — Advance without hunting.**
As an agent, I want completing a step to move the cursor forward automatically, so that I do not spend rounds finding the next step.
Acceptance: completing a leaf advances to the next undone sibling; completing the last child lands on the parent; a parent cannot complete before its children; batch completion is all-or-nothing.

**A3 — Work on a branch or a parallel task without losing the main line.**
As an agent, I want to jump to a node and park/activate cursors, so that I can investigate or run a second task and return.
Acceptance: `plan_goto` moves without completing; `plan_cursor` creates/activates/shelves/deletes; the view marks every cursor (`←cN`), active or shelved.

**A4 — Load the method that fits the task.**
As an agent, I want to load a reusable subtree under a step, so that guidance arrives exactly when the task needs it.
Acceptance: `plan_load` lists loadable book trees, loads one under a parent, the loaded root is a boundary that auto-advance cannot cross, and loading the same tree twice is refused.

**A5 — Continue a forked session from the source plan.**
As an agent in a forked session, I want to inherit the source session's saved plan, so that a branch does not restart setup.
Acceptance: `plan_inherit <source-session-id>` copies done marks and cursors, records provenance, recomputes `⚠stale`, and refuses to overwrite a plan with done nodes unless `force:true`.
Known limitation: the host does not expose the fork parent id, so the source id is explicit (F7).

**A6 — See only the window I need now.**
As an agent, I want the injected view limited to the path, past titles, the current text and the next DFS steps within a budget, so that context stays small and the cache prefix stays stable.
Acceptance: past siblings appear as titles only; the current node is never clipped; the budget cuts only the tail; no per-turn injection outside plan events.

**A7 — Recover from a refusal without guessing.**
As an agent, I want a failed plan call to name the reason and the alternative, so that I can fix it in one round.
Acceptance: e.g. missing tree → lists loadable trees; clobbering without force → says `force:true`; wrong cursor → names the active cursor.

### Principal

**P1 — See the plan and progress.**
As the principal, I want a read-only sidebar panel with the full tree (ids, ✓, cursors, leaf text), so that I can judge whether the agent is on track.
Acceptance: panel reads `GET /tree-plan/state?session=…` (never the transcript), shows the tree structure first, and updates while visible.

**P2 — See exactly what the plugin injects.**
As the principal, I want the protocol section and the tool-result view shown verbatim with character counts, so that I can critique the injection rather than guess.
Acceptance: two labelled sections (system-prompt injection, tool-result injection) with counts; the tree section stays separate.

**P3 — Read Chinese while the agent reads English.**
As the principal, I want a panel language toggle independent of the agent's language, so that each side reads comfortably.
Acceptance: 中/EN toggle affects only the panel; `DSH_TREE_AGENT_LANG` / `DSH_TREE_USER_LANG` are independent; missing translations fall back to the canonical string.

**P4 — Keep control of the outside world.**
As the principal, I want the plugin to never use the network and never push the public repo without my command, so that adoption does not leak or surprise.
Acceptance: no network code; feedback is local Markdown; the release gate scans terms; the public repo is pushed only on the principal's word.

**P5 — Survive reloads and branches.**
As the principal, I want the plan to survive a reload and to be inheritable in a fork, so that work is not lost mid-thread.
Acceptance: per-session snapshot restores done/cursor; `plan_reset` discards; inheritance is explicit and recorded.

### Book author

**C1 — Edit the book safely.**
As a book author, I want plain-text trees with unique ids and a doctor, so that edits cannot silently break addressing.
Acceptance: `npm run doctor` validates shape/ids/titles/length; the book is a git repo; `⚠stale` marks loaded nodes whose book source disappeared.

**C2 — Keep translations structurally aligned.**
As a book author, I want both languages on the same node, so that translations cannot drift apart.
Acceptance: `title_zh`/`text_zh` on the same object; missing translation falls back; no parallel files.

## Walk-through: principles and requirements against the stories

| Principle / requirement | Stories | Evidence today | Verdict / gap |
| --- | --- | --- | --- |
| P1 one tree, book global, plain text + git | A1, A4, C1 | state/book tests, doctor, git book | pass; session-start creation not literal (F2) |
| P2 freedom, only completion gate hard | A3 | goto/cursor tests | pass |
| P3 framework does what it can | A2, A5 | complete/advance, fingerprint inherit tests | pass; fork auto-inherit by fingerprint (no host parent id) |
| P4 cache-friendly injection | A6 | protocol static, tool-tail views; design.md | partially — no cache measurement story yet (F10) |
| P5 tree governs how, not what/done | A1, A4, C1 | protocol + root r1-3 task typing | pass |
| P6 book universal, project facts in docs | C1 | provenance map, doctor | pass; live root r4 had stale project-tree guidance (F4) |
| R0 loop | A1, A2 | state tests | pass in-tool; session-start gap (F2) |
| R1 ids/batch/cursors/load | A2, A3, A4 | tests, smoke | pass; cross-parent batch default documented |
| R2 sidebar | P1, P2, P3 | endpoint verified; screenshots; no client unit tests | pass visually; client boot regression risk (F8) |
| R2.5 window/timing | A6 | window.test 5 cases | pass; budget never exercised end-to-end on a large book (F9) |
| R7 persistence/inherit | A5, P5 | 36 tests incl. inherit | pass; manual id, no TTL (F6/F7) |
| i18n | P3, C2 | i18n tests | partially — software-build/task-dispatch have no zh fields (F5) |
| Privacy / no network | P4 | docs only; no runtime test | pass by inspection; weak evidence (F11) |

## Findings (honest list, 2026-12-03)

| id | severity | finding | action |
| --- | --- | --- | --- |
| F1 | process | No user stories existed; requirements were feature-shaped. | fixed by this document |
| F2 | high | A fresh session had no plan until a plan tool was called; R0 says "session starts with the root tree". | fixed 2026-12-03; refined 2026-12-04: behaviour-based reminder after 5 steps without a plan tool (configurable), uniform for fresh/fork/reload |
| F3 | medium | Docs drift: header status, R2.5 "implementation pending", R2 acceptance still described the removed cursor list, R7 absent. | fixed in requirements doc |
| F4 | medium | Book drift: task-dispatch told the agent to use removed `plan_writeback`; live root r4/r4-2 referenced an unimplemented "workspace derivation". | fixed in the live book |
| F5 | medium | `software-build` (15 nodes) and `task-dispatch` (9 nodes) have zero zh fields; the 中 toggle shows English for the agent's own operating books. | pending translation |
| F6 | low | Snapshots accumulate per session (currently 4 files / 36 KB); no TTL/list/clean command. | add `plan_snapshot` list/clean later |
| F7 | low | Fork auto-inherit relies on a deprecated synchronous event read and matches message-id fingerprints. | documented; if the API disappears, auto-inherit is dropped (explicit `plan_inherit` remains) |
| F8 | medium | Bundle load failures are silent (no tools, no protocol) and were observed twice; nothing surfaces it. | add post-install verification to README + doctor note |
| F9 | low | Kernel window budget is covered by unit tests but never exercised end-to-end on a large book; later-sibling text may dominate the budget. | add a large-book budget test |
| F10 | low | No cache-hit measurement story; prefix stability is argued, not measured. | decide whether to measure (acp_cache) in the pilot |
| F11 | low | Privacy/no-network is documented but has no automated check. | optional: grep test for network APIs |
| F12 | low | Public repo (0.2.1) intentionally lags private main (0.2.2); strangers get no `software-build`/`task-dispatch` examples. | release story + decide example set |
