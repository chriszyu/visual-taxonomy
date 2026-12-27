# Agent instructions

## Agent commit attribution

For every agent-authored or meaningfully agent-assisted commit, use the existing authorized Git author/committer and authentication. Do not change Git identity, credentials, repository permissions, or prior history solely for attribution.

Use a concise Conventional Commit subject (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, etc.). Explain the intent in the body when it is not obvious. End the message with a blank line followed by Git trailers in this format (example only):

```text
chore: add agent commit attribution

Agent: Codex
Model: GPT-6.2
Task: none
Human-reviewed: pending
Co-authored-by: Codex <codex@localhost>
```

- `Agent`: the actual coding tool (e.g., Codex, Claude Code, Antigravity). `Model`: the actual underlying model, or `unknown` if not exposed. For additional meaningful contributors, add `Collaborator-Model: <agent> / <model>` and a separate `Co-authored-by` trailer for each when an identity is known.
- `Task`: an associated issue number (e.g., `#42`), or `none`. Never invent issue numbers, models, collaborators, or review receipts. Do not include private prompt content, credentials, or sensitive data.
- `Human-reviewed`: `pending` until a human has explicitly reviewed the exact change; use `yes` only with actual review evidence, or `no` when confirmed unreviewed. Agent review, passing tests, and task authorization are not human review.
- `Co-authored-by`: use the agent's configured or verified co-author name and email. For Codex, the existing project convention is `Co-authored-by: Codex <codex@localhost>` unless a trusted integration supplies a different identity. A local alias records attribution in the message but may not link to a GitHub account. Never guess an email or impersonate a person or provider.

Keep the same metadata in the PR description so it can survive squash merges. When authorized to squash-merge, explicitly preserve the relevant trailers in the resulting commit message, accurately reflecting all contributors and verified review status. If a merge tool cannot preserve the trailers, report that limitation before merging. Do not rewrite existing commits to add attribution.

Repository governance, branch protection, tests, and privacy rules remain in force. The trailers are an audit convention, not proof of authorship or review; Git Blame still identifies the last recorded author, with agent details accessible in that commit's message.

## Public discoverability

For intentionally public changes, follow the [repository discoverability standard](https://github.com/chriszyu/chriszyu/blob/main/docs/repository-discoverability.md). Use descriptive topics and public metadata, useful documentation and stable machine-readable data. Never optimize or cross-link private, authenticated, confidential, or intentionally non-indexed content. Do not imply guaranteed search ranking or unrestricted third-party media rights.

When editing `data/taxonomy.json`, run `python3 scripts/generate_taxonomy_index.py` and `python3 scripts/generate_taxonomy_index.py --check` and validate against `data/taxonomy.schema.json`. Keep the private preview boundary unchanged.
