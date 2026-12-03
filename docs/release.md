# Release flow (two-repo model)

This repo is the **private work repo**. Development happens here on feature
branches. The public repo is release-only.

| Repo | Role |
|---|---|
| `xi-lab-bot/tree-plan` (private) | work: branches, PRs, all commits |
| `xi-lab-bot/dsh-tree-plan` (public) | releases: one commit per version, append-only |

## GitHub Flow

1. `main` is always releasable.
2. Branch: `git switch -c feature/<topic>` or `fix/<topic>`.
3. Commit, push the branch, open a PR against `main`.
4. CI runs `npm test`; review the diff.
5. Merge (merge commit), delete the branch.
6. Never push unfinished work to the public repo.

## Release

1. On `main`: bump `package.json` version, update `CHANGELOG`/release notes.
2. `git tag -a vX.Y.Z -m "vX.Y.Z"` and push the tag.
3. Export the tracked tree to the public clone
   (`git archive vX.Y.Z | tar -x -C ../dsh-tree-plan-public`), then run
   `/root/team/tools/public-release-check.sh` against it.
4. In the public clone: commit `Release vX.Y.Z`, push `main` (append-only, no
   force push), create the GitHub release from the tag.
5. First-hand design inputs and personal books stay in the private repos; the
   public tree contains only processed, shareable material.
