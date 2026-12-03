# Feedback

We want feedback from real use — bugs **and** opinions: what worked, what was missing, what felt wrong. Nothing is uploaded automatically.

## What a good report contains

1. **What you were doing** — task type (writing code, research, ops, planning), rough length of the session.
2. **What happened** — the tool call or view (copy the relevant lines), and what you expected instead.
3. **Your opinion** — what you liked, what you would remove, what you wanted but the plugin does not do.
4. **Environment** — plugin version (`tree-plan` in the plugin list), DSH version, Node version, OS.
5. **Optional diagnostics** — book validation result and the last error text, with anything sensitive removed.

Do not paste API keys, customer data, internal hostnames, or full private documents.

## How to submit

Open a GitHub issue: <https://github.com/xi-lab-bot/dsh-tree-plan/issues>. Two templates are provided:

- **Bug report** — reproduction + expected behavior.
- **Feedback / idea** — opinions and suggestions, including "I stopped using it because…".

Both templates carry a checkbox confirming you reviewed the content before submitting. Submitting the issue is the consent: the project never collects anything in the background.

## Hard line: the plugin never uses the network

The plugin makes no network requests and has no automatic submission, not even opt-in. Collecting and uploading feedback is the user's job: trusted users run `tree-plan doctor` locally (planned; version, book validation, last error), read the report, and paste it into an issue themselves. The plugin does not phone home, does not check for updates, and does not send usage data.
