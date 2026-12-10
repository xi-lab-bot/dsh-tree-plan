# Skill intake, round 1

Status: **vendored, converted, verified; loading trial done and it found three plugin/book defects.**
Started 2026-12-04. One round = 2 sources × 5 skills, `SKILL.md` text only.

Read §6 first if you only want the outcome of the dogfood run; §7 and §8 are the part the
maintainer needs.

## 1. Acceptance and evidence

Acceptance was written before fetching (kept from the first attempt, unchanged).
Every claim below was re-run in the reporting session; "not validated" is stated where it applies.

| # | Check | Command | Exit | Result |
|---|-------|---------|------|--------|
| 1 | Book doctor: 0 errors | `node scripts/doctor.js --dir examples/books` | 0 | `10 tree(s) checked; 0 error(s), 12 warning(s)` — all 12 are `text is N chars (> 2000); consider splitting` |
| 2 | Both trees load through `plan_status` + `plan_load` | `plan_load superpowers-skills`; `plan_load anthropics-skills` | ok | `superpowers-skills` → 69 nodes under `skill-intake:s4-1`; `anthropics-skills` → 85 nodes under `verification-before-completion-1-3` (which is D1 again: the loaded tree became a child of a leaf node). |
| 3 | Superpowers tree loaded on a real task and it changed a decision | see §6 | ok | `verification-before-completion-1-3` (Gate Function) and `-1-4` (Common Failures) changed the shape of this report twice; recorded in §6.2 |
| 4 | Every vendored `SKILL.md` sha256 matches the pinned commit | `sha256sum -c SHA256SUMS` (self-consistent) | 0 | **Not verified against upstream this session** — the sandbox has no outbound HTTPS (§5). Internal consistency was verified instead (§3, §4). |

Extra check with its own command, because the report should not rest on the converter's word:

```
node /tmp/verify-books.mjs      # exit 0, problems=0
```

It reads each book, extracts `provenance.path` + `provenance.section`, and asserts that every
node's `text` occurs **verbatim** in the vendored `SKILL.md`; it also asserts `sources[].sha256`
equals the file on disk, the trigger text is ≤120 chars, and `licenseNotice` is present.
It reported `nodes=85 chars=61645 texts=77` for `anthropics-skills` and `problems=0`.

## 2. Sources

| Source | Repo | Commit | License evidence | Skills | Fetched |
|--------|------|--------|------------------|--------|---------|
| `obra/superpowers` | https://github.com/obra/superpowers | `22f0b463e7a5e579904dd6211a520321035526f7` | MIT, repository `LICENSE` (Copyright (c) 2025 Jesse Vincent) | brainstorming, writing-plans, systematic-debugging, test-driven-development, verification-before-completion | 2026-12-04 |
| `anthropics/skills` | https://github.com/anthropics/skills | `6e83444ffacecd38b93d1be8381967de84a427f6` | Apache-2.0 **per skill** (`skills/<name>/LICENSE.txt`); the repository has **no** root LICENSE | skill-creator, docx, frontend-design, mcp-builder, webapp-testing | 2026-12-04 |

`anthropics/skills` has 7 skills at this commit. `doc-coauthoring` was **excluded**: it ships no
`LICENSE.txt` and the repo has no root license, so its terms are unknown — the stop rule was
applied at fetch time (`MANIFEST.json.excluded` records it). `artifacts-builder` was not fetched
in this round; it carries the same per-skill `LICENSE.txt` and belongs in round 2.

## 3. Vendored files

`skills/<source>/<commit>/<skill>/SKILL.md`, byte-for-byte, plus `SHA256SUMS`, `MANIFEST.json`,
`LICENSE` (superpowers) / per-skill `LICENSE.txt` (anthropics). Scripts and resources were not fetched.

| File | Bytes | sha256 |
|------|-------|--------|
| `superpowers/22f0b46.../brainstorming/SKILL.md` | 15190 | `2c9ca71f94886f9ca9f4aef055f7cafb3e1a9bdf3aeebf8f4cb547c69405d207` |
| `superpowers/22f0b46.../writing-plans/SKILL.md` | 10335 | `a6c67c1900064347c2a329990dd3c555657c51c3ec53b259a08aa01a2c26139a` |
| `superpowers/22f0b46.../systematic-debugging/SKILL.md` | 9530 | `51c6435d98c83c42c96ba7c35725a0b2c376cd487fb1a4e6bd0ddbe7e33ef202` |
| `superpowers/22f0b46.../test-driven-development/SKILL.md` | 9578 | `64b03fce4aee5a97a93160cea8111f3ba13a17b7c001db4bd5836d67fd10705d` |
| `superpowers/22f0b46.../verification-before-completion/SKILL.md` | 3646 | `2befe7fc55bcadaa3d97dd9e8efeb633d2561c0ebe74c5a8b17c4d9e7e4520b3` |
| `anthropics/6e83444.../skill-creator/SKILL.md` | 33168 | `dcd4803e61e913e6fc27294184cd3a71f09f5e924ff20c8a9a20173e7b3c2bcf` |
| `anthropics/6e83444.../mcp-builder/SKILL.md` | 11129 | `b483b56d6673134497e45489c317f26ae0f1429c194db0297e43073e17e6748c` |
| `anthropics/6e83444.../frontend-design/SKILL.md` | 9390 | `d91970639e9f5c37682ac7ab60094d35f1c7c1f38d731bd56396563aee10c1d3` |
| `anthropics/6e83444.../docx/SKILL.md` | 7488 | `895d5aa6c4cd98e4aed4c995d846f056f3549086e79bcd6617afea6014f82288` |
| `anthropics/6e83444.../webapp-testing/SKILL.md` | 3913 | `51b7349e77ec63b7744a6f63647e7566a0b4d2e301121cc10e8c2113af6556a2` |

Full paths are `skills/superpowers/22f0b463e7a5e579904dd6211a520321035526f7/<skill>/SKILL.md`
and `skills/anthropics/6e83444ffacecd38b93d1be8381967de84a427f6/<skill>/SKILL.md`.

## 4. Conversion (mechanical, reproducible)

One markdown heading = one node. Never merged, split or reordered.

- Skill node: id = skill name; `text` = the frontmatter `description`; `provenance.section = "frontmatter"`, `line = 1`.
- Section node: `text` = the section body verbatim (only leading/trailing **blank lines** trimmed);
  `provenance.section` keeps the heading line itself (`## First: What Do You Actually Know?`), `line` = heading line number.
- Book root: id = `<source>-skills`; trigger text is **ours** (113 chars for superpowers, 115 for anthropics —
  task types, keywords, and what it will not help with; no upstream wording).
- `sources[]` per book: repo, commit, fetched date, license, license path, permalink, and per-skill sha256.
  `licenseNotice` states the license facts (§2) at the top of the book.

Deviations from "verbatim text", all listed here because they are the only ones:

1. Frontmatter is not part of the body; it only supplies the skill node's `text`.
2. The heading line lives in `provenance.section`, not in the node text (so no text is invented, none lost).
3. Leading/trailing blank lines are trimmed from each section block.

Reproducibility: re-running `/tmp/convert-skills.mjs` regenerated both books **byte-identical** to
the committed copies (`diff` empty, exit 0). The converter and the fetcher are throwaway scripts in
`/tmp`; if this becomes a recurring round they should move into `scripts/`.

## 5. Network, and what could not be verified

`github.com` resolves (20.205.243.166) but outbound HTTPS is blocked in this sandbox:

```
curl -m 6 https://github.com   -> curl: (28) Operation timed out after 6000 milliseconds with 0 bytes received
```

So this session **could not** re-download the pinned commits and prove byte equality against
upstream. What was proven: the files on disk match the sha256 recorded at fetch time, and those
sha256 values match the ones written into both books' `sources[].skills[]`. That is one chain,
not two independent ones — the gap is the upstream leg, and it is the reason acceptance #4 is
marked "not verified against upstream".

## 6. Loading trial (s4-1: "load it for real")

### 6.1 What was done

`plan_cursor new` (c2, lands on the step) → `plan_cursor activate c2` → `plan_load superpowers-skills`
→ 69 nodes appeared under `skill-intake:s4-1` → `plan_goto
superpowers-skills:verification-before-completion-1-3` to read the Gate Function, then its siblings
`-1-4` (Common Failures) through `-1-7` (Key Patterns).

`anthropics-skills` was then loaded the same way (85 nodes). It landed under a **leaf**
(`verification-before-completion-1-3`), and the very next hint became `Complete
[anthropics-skills:skill-creator-1-1] ... then [superpowers-skills:verification-before-completion-1-3]`
— the leaf was no longer a leaf, so it could not be completed either. D1 does not depend on the
parent being a task step; it applies to any node.

### 6.2 Did the guidance change anything? Yes, twice.

1. The Gate Function (`IDENTIFY → RUN → READ → VERIFY → ONLY THEN claim`; "Skip any step = lying, not
   verifying") is why §1 carries a command and an exit code per row instead of a summary, and why
   acceptance #4 is marked as not verified rather than left implied.
2. `Common Failures: "Agent completed | VCS diff shows changes | Agent reports success"` and
   `Key Patterns: "Agent delegation: check VCS diff, verify changes"` — this session took over work done
   by earlier sessions, so the diff (`git status`, `git diff --stat`) was inspected and the vendored
   text was re-checked by an independent verifier instead of trusting the handoff.

Without the tree the natural output would have been a prose "done" plan; the tree made the evidence
table and the explicit non-validated section non-optional.

### 6.3 View cost (measured, not guessed)

`lib/view.js`'s own renderer, on the committed books:

| Book | root view | per-skill view avg | max |
|------|-----------|--------------------|-----|
| `superpowers-skills` | 9107 chars | 8142 | 9210 (`brainstorming`) |
| `anthropics-skills` | 9968 chars | 7589 | 10175 (`skill-creator`) |

So **every `plan_status` / `plan_load` / `plan_goto` while a skill subtree is loaded costs ~9–10k
characters** (~2.5k tokens), because the window renders full text for the first expanded nodes.
In this session the cost checker itself reported about 420k tokens consumed since the last plan
update, with an expected plan cost of 263 — the view is the whole reason.

## 7. Plan node vs actual work (dogfood record)

| Plan node | What actually happened |
|-----------|------------------------|
| r1, r2, r3 (`Understand / Explore / Align`) | Walked and completed in the first attempt. r3-4 says "wait for confirmation"; the dispatch message from Watson **was** the confirmation, so no separate confirmation round was spent. |
| r4 (`Load a subtree`) | Loaded `skill-intake` in the first attempt; this session reloaded it after the book changed on disk (`plan_refresh` was not enough, the tree revision was new). |
| s1 (`Set the scope`) | Done in the first attempt (licenses checked before fetching; `doc-coauthoring` dropped on the stop rule). |
| s2 (`Vendor verbatim`) | **Deviation:** the fetch ran in an earlier session; this session verified the result instead of re-fetching (no network, §5). The node was marked done on the *verified* artifact, not on a fresh fetch. |
| s3 (`Convert and attribute`) | Done in the first attempt; this session re-ran the converter and the verifier. |
| s4-1 (`Load it for real`) | **Deviation, and a plugin defect:** the book was loaded *under the very step that was supposed to prove it*. `plan_load` documents that the loaded root is a "task boundary", but the completion gate still demands every child: after `plan_cursor activate c1` the tool's own next-action hint was `Complete [superpowers-skills:brainstorming-1-1] ... and the other children, then [skill-intake:s4-1]` — i.e. 69 nodes. There is no unload/detach tool. **The plan was reset and re-walked so the record is honest** (see §7.1). |
| s4-2 (`Record evidence`) | This section. |
| s5 (`Upgrade by diff`) | **Cannot be completed in round 1:** there is no upstream delta to diff. It has no N/A or skip mark, so the tree can never show 100% — and s6's own text says distillation "must not block intake", which is the same problem s5 does not solve. Left open on purpose. |
| s6 (`Distill later`) | Not applicable this round, by its own text. |
| root `r` | Left open because s5 is open. |

Other deviations worth naming:

- The plan was replayed from s1 onward in a session where s1–s3 had already been done by other
  sessions; the nodes were marked done on the strength of re-run checks, not of fresh work.
- `plan_cursor shelve` of the only active cursor makes the tool render the **whole tree**: 46 KB in
  one response (`35921 bytes omitted`, spill file
  `/tmp/dsh-spill-wrV4l6/session-6d9ea625172b/1b6c1c6a2a37-plan_cursor.txt`). That is a cost accident,
  not a feature.

### 7.1 Why the plan was reset (recovery path, documented)

After the trial, `skill-intake:s4-1` had the 69-node subtree as a child and could never be completed.
`plan_reset` + `plan_load skill-intake` + re-marking `s1..s4` (all genuinely done) was the only
way back to a plan record that matches reality. That sequence is the workaround the plugin should
not require; it is filed in §8 as D1.

Outcome of the replay: `r1..r4` and `s1..s4`, `s6` are marked done and the cursor sits on
`skill-intake` ("complete the parent to continue"), which reports *5 of 6* children done. The plan
therefore ends at 5/6 by design, not by omission — `s5` (upgrade by diff) has no new snapshot to
diff in round 1, and the plugin offers no N/A mark (D3). Batching worked once chained from a leaf
(`nodes: [s4-1, s4-2, s4]`); a batch whose first id is not the current cursor is rejected with
`node X is not the current cursor node`.

## 8. Defects found (plugin and book)

| # | Severity | Where | Problem |
|---|----------|-------|---------|
| D1 | **blocker for dogfood** | `plan_load` + completion gate | A subtree loaded under a step becomes an unremovable child of that step, so the step can never be completed without completing all of it. "Task boundary" only stops the cursor entering; it does not exempt the parent. No unload/detach. Only `plan_reset` recovers. |
| D2 | high (cost) | `plan_cursor shelve` with no other active cursor | Renders the entire tree in the response (46 KB here). Should return a one-line confirmation. |
| D3 | high (design) | conditional steps | No N/A / skip mark. `s5-1 "New snapshot"` and `s6 "Distill later"` make the tree permanently <100%, contradicting s6's own "do not block intake". |
| D4 | medium (cost) | `renderView` window | ~9–10k characters per call while a skill subtree is loaded, because 2 full node texts are always rendered. The cost checker's "expected ~263 tokens vs 420k used" gap is this. |
| D5 | medium (book) | `skill-intake` s3-1 | ">12 sections" is ambiguous: by H2 count nothing triggers (skill-creator has 9 H2), by all headings two skills need grouping (skill-creator 34, mcp-builder 27). The book should define section = H2. |
| D6 | low (book) | `skill-intake` s4-1 | The step says "clean session"; a session that already ran s1–s3 cannot be clean. Either say "a session that has not yet loaded this book" or make the trial a child task of its own. |
| D7 | low (book) | `skill-intake` s2 | Says "record repo URL, commit SHA, fetch date, license"; it does not say where the fetch script lives, which is exactly why two rounds of scripts ended up in `/tmp` and were nearly lost. |

## 9. Open items for round 2

1. Add `artifacts-builder` (anthropics, per-skill Apache-2.0) and one or two more superpowers skills;
   keep the 5-skill-per-source shape.
2. Move the fetcher and converter from `/tmp` into `scripts/` so the round is repeatable (D7).
3. Decide what "section" means for s3-1 (D5), and whether the book needs an N/A mark (D3).
4. Re-verify upstream bytes when a network path exists; until then acceptance #4 stays qualified.
5. The three defects D1/D2/D3 are plugin-side, not book-side: hand them to the maintainer rather than
   patching the book around them.

## 10. Files in this round

- `skills/` — 10 `SKILL.md` + `SHA256SUMS` + `MANIFEST.json` + licenses, one folder per source/commit.
- `examples/books/superpowers-skills.json` — 69 nodes, 46,297 chars of text.
- `examples/books/anthropics-skills.json` — 85 nodes, 61,645 chars of text.
- `docs/research/round-1-skills-intake.md` — this report.

## 11. Maintainer review (2026-12-04, Watson)

- **Upstream bytes independently verified.** The build host reaches GitHub through the documented
  Windows proxy (`http://172.23.80.1:7897`); raw.githubusercontent.com returns the pinned bytes and
  all **10/10** `SKILL.md` sha256 match the vendored files and the `sources[].skills[]` entries
  (command used by the maintainer: one curl per skill against the pinned commit). Acceptance #4 is
  therefore **closed**: two independent chains agree.
- Doctor re-run: `10 tree(s) checked; 0 error(s), 12 warning(s)` — warnings are only the >2000-char
  imported sections, expected for verbatim imports.
- D1 confirmed as a real design defect: `boundary` only stops cursor auto-advance; the completion
  gate still requires the loaded root (a child) to be done. Disposition: add `plan_unload` (detach a
  loaded boundary child) rather than exempting boundary children from the gate — unloading keeps the
  tree honest. Tracked as plugin issue.
- D2, D3, D4 accepted; dispositions: D2 short confirmation when no active cursor remains; D3
  `plan_skip` (N/A mark, counts as gate-satisfied, rendered distinctly, auditable) — pending
  principal sign-off because it changes tree semantics; D4 noted (current-node text is never clipped
  by design), options deferred.
- D5–D7 (book wording) accepted; will land with the next book edit.
