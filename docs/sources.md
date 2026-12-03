# Where the starter books come from

The seven JSON files in `examples/books/` are **digests, not copies**. Each one
paraphrases the practices of a widely used agent skill or of a long-established
engineering discipline, then arranges them as tree nodes so the guidance loads
at the moment it is needed.

The digests were checked against **obra/superpowers v6.1.1** on 2026-12-02 (the files were fetched through the local Windows proxy at `172.23.80.1:7897`; the project resolves that proxy per command, it is not a persistent environment setting). Re-check the upstream files if a skill changes.

Rules used while digesting:

- Keep only guidance that stays true when the project name changes.
- Prefer one concrete check over three adjectives.
- Drop tool-specific steps, team-specific workflows, and project facts.
- When a source uses distinctive wording, paraphrase it; never copy whole
  passages.

## Sources

| Book | Widely used source(s) | What was digested | What was left out |
|---|---|---|---|
| `requirements.json` | Socratic requirement elicitation; the "brainstorm before building" and "write the spec first" practices in [obra/superpowers](https://github.com/obra/superpowers) (`brainstorming`, `writing-plans`) | Restate, unknowns, few design-changing questions, observable acceptance criteria, decisions with reasons, explicit sign-off | Long PRD templates, stakeholder maps, estimation |
| `planning.json` | [obra/superpowers](https://github.com/obra/superpowers) (`writing-plans`, `executing-plans`) | Small verifiable steps, dependency/risk ordering, checkpoints, one step at a time, re-plan on new facts | Calendar schedules, effort estimates, tool-specific task systems |
| `tdd.json` | [obra/superpowers](https://github.com/obra/superpowers) (`test-driven-development`) and Kent Beck's TDD cycle | Red/green/refactor, smallest failing test, edge cases one at a time, small commits | Language/framework setup, mocking recipes |
| `verification.json` | [obra/superpowers](https://github.com/obra/superpowers) (`verification-before-completion`) | Checks derived from acceptance, fresh run, captured evidence, edge cases, honest "not verified" | Release checklists, CI configuration |
| `debugging.json` | [obra/superpowers](https://github.com/obra/superpowers) (`systematic-debugging`) and classic reproduce/minimize/hypothesize practice | Stable reproduction, minimal case, falsifiable hypothesis, experiment, root-cause fix, regression test | Profiler walkthroughs, language-specific tooling |
| `code-review.json` | [obra/superpowers](https://github.com/obra/superpowers) (`requesting-code-review`) and common review checklists | Small scoped diffs, correctness first, surface/safety checks, respond to every finding, evidence-based approval | Style-guide debates, approval policy |
| `root.json` | Not a skill: the minimal session scaffold the plugin requires | Understand, explore, align, load a subtree | Everything domain-specific |

Format conventions (node shape, ids, when a node is a step) follow
[anthropics/skills](https://github.com/anthropics/skills) and
[obra/superpowers](https://github.com/obra/superpowers): small, self-contained
guidance that an agent can load progressively.

## Editing

These are templates. Copy a file, rename the tree `id`, change the nodes to fit
your domain, and keep it in your own book folder. If a line would be wrong for a
different project, move it into that project's documentation instead.

## Version pin

- Source repository: `obra/superpowers`, tag `v6.1.1` (fetched 2026-12-02).
- Format reference: `anthropics/skills` (public repository).
- If you update a book, say which upstream version you checked in the commit message.
