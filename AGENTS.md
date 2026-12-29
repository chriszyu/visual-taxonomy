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

## Project coordination and handoff

Use the three tier names in [the architecture proposal](docs/proposals/library-v1/). Core owns contracts and validation, Analyzer handles acquisition and interpretation, and Explorer presents references. The user controls the library. Treat draft schemas and CLI examples as proposals until #46 receives independent review and explicit owner acceptance. Preserve human corrections and require an approved scope before sharing data with any external agent.

The [roadmap issue #45](https://github.com/chriszyu/visual-taxonomy/issues/45) is the canonical live index of phases, status, dependencies and task-specific ChatGPT/Gemini recommendations. See [project coordination](docs/project-coordination.md) for the stable workflow. Read these and the task before working. GitHub Projects is an execution view of issues, not a second roadmap source.

- Every agent must [check out one unblocked issue](docs/project-coordination.md#claim-and-handoff) before starting work. Check the board, recent comments, branches and open PRs. Post your actual agent/model, scope, files, branch and dependencies, add `agent:checked-out`, then reread the issue to verify the label and your claim. Stop on overlapping claims and ask the owner to resolve conflicts.
- Post the handoff before releasing your claim. Remove `agent:checked-out` only after the last active contributor checks in. Check open PRs before taking over a released issue.
- Do not begin a blocked task or modify shared contracts until its approval gate is satisfied. Use isolated branches; do not push directly to main or self-merge. Keep architecture/contract, player, ingestion, private migration and editorial audits in their specified workstreams.
- Before ending a session, post a handoff on the associated issue: **Completed; Verification** (commands/results and any unrun checks); **Remaining; Blockers; Artifacts** (branch, PR, commit); **Next action; Disposition** (ready for review, blocked, partial or done). Do this even if no commit was made. Update the parent roadmap or cross-link if the phase state materially changes. Never imply a merged PR completes an entire phase. Human review is pending until explicitly evidenced.
- Editorial relevance and storytelling classification are separate decisions. Use the approved rubric and inspected evidence before adding move tags; preserve original data and non-reference dispositions. An attractive image or fandom interest alone is not evidence of a storytelling mechanism, but such work can qualify if the mechanism is observed. Never publish private media, manifests, personal selections or paths to public issues/PRs/Git. Keep only generic tracking and aggregate metrics public; get explicit approval before expanding media distribution.
