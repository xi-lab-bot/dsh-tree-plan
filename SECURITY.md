# Security

## Supported versions

| Version | Supported |
|---|---|
| 0.3.x | yes |
| < 0.3 | no |

This is a young project; security fixes land on the latest release line.

## Reporting a vulnerability

Please do **not** open a public issue for a vulnerability. Use GitHub's private
vulnerability reporting on this repository (Security → Report a vulnerability),
or open a minimal issue asking for a private channel. Include: affected
version, a reproduction, and the impact you can demonstrate. We aim to
acknowledge within a few days.

## Trust model

The plugin is a local DSH bundle. It:

- **never uses the network** — no telemetry, no update checks, no remote calls;
- reads the book folder (default `~/.dsh/tree-book`) and writes per-session
  snapshots to `~/.dsh/tree-plan/sessions/` (override with `DSH_TREE_STATE_DIR`
  / `DSH_TREE_BOOK`);
- never executes book content, hooks or shell commands (hooks are not
  implemented yet);
- registers an authenticated-by-the-host HTTP endpoint (`/tree-plan/state`) that
  returns the calling session's own plan state; it does not enumerate other
  sessions' plans.

Book files are treated as **code**: only load trees you trust, review changes,
and keep them in git. A malformed or hostile tree can make `plan_load` fail or
make the agent follow misleading guidance — it cannot execute anything by
itself.

The sidebar panel is a client bundle served from the installed package; it reads
the endpoint above. It has no write path in this version.

## Release integrity

Public releases are built from the clean export repository
(`xi-lab-bot/dsh-tree-plan`) with a gate that scans for forbidden terms,
secrets, large files and stray worktree changes. Release commits are tagged;
GitHub Actions runs the test suite on every push.
