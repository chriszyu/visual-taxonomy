# Project coordination

The [master roadmap (#45)](https://github.com/chriszyu/visual-taxonomy/issues/45) is the live issue index and status source. This document describes durable process and proposed GitHub Projects configuration; it does not snapshot status or imply that the board already exists.

## Workstreams

- **Player:** reusable visualization, versioned taxonomy and portable library contract, provider-neutral ingestion, integration and distribution.
- **Personal library:** editorial relevance audit, private preview coverage, classification of qualified references and reversible migration. Do not assume every social-media save has a storytelling mechanism.
- **Shared governance:** task coordination, media rights/privacy and independent QA.

The player should be able to load different collections without source changes. The personal library is a separate collection, not an implicit public dataset. Architecture decisions belong to #46; editorial audit criteria belong to #47. Neither is pre-approved by this planning document.

## Project configuration

Create an account-level **private** GitHub Project titled **Visual Taxonomy — Roadmap**, link the issues indexed in #45, and configure these fields:

| Field | Options/type |
|---|---|
| Status | Backlog, Ready, In progress, Blocked, Review, Done |
| Phase | P0 Foundation, P1 Visualization, P2 Personal library, P3 Portable architecture, P4 Integration, P5 Distribution, Shared |
| Workstream | Player, Personal library, Shared governance |
| Priority | P0 critical, P1 next, P2 normal, P3 later |
| Capability tier | T4 architecture, T3 complex engineering, T2 scoped execution, T1 routine |
| Recommended ChatGPT | Text: model and effort |
| Recommended Gemini | Text: model and effort |
| Claimed agent | Text: actual tool/agent or unclaimed |
| Actual model | Text: actual model and effort, or unknown |
| Human review | Required, Pending, Approved |

Views: roadmap grouped by phase; Kanban grouped by Status; agent queue filtered to Ready and unclaimed; personal library filtered by workstream. Prefer issue links for dependencies and project fields for views, with #45 for the phase-level summary. Auto-add new relevant issues only where supported, sync closure status without inferring epic completion from a merged PR, and keep personal data out of public tracking. See #49 for execution and verified project URL.

## Model routing

| Capability | ChatGPT | Gemini | When to use |
|---|---|---|---|
| T4 architecture | Astra High | Carbon High | Expensive-to-reverse decisions, architecture contracts, independent integration audit |
| T3 complex engineering | Sol Medium–High | Neon Medium–High | Cross-module work, architecture implementation, difficult visual editorial judgment |
| T2 scoped execution | Terra Medium | Helium Medium | Explicit scope, testable acceptance, calibrated media batches |
| T1 routine processing | Terra Low | Hydrogen Low | Issue hygiene, routine metadata or mechanical repetitive tasks |

The recommendations are proposed operational alternatives, not measured cross-provider equivalences. Use the model available in the agent's environment and appropriate to its tools and media modality; escalate if ambiguity or failures warrant it. Record actual model, not recommended model. Validate the routing with #52.

## Claim and handoff

All agents follow [AGENTS.md](../AGENTS.md). Search [checked-out issues](https://github.com/chriszyu/visual-taxonomy/issues?q=is%3Aissue+is%3Aopen+label%3Aagent%3Achecked-out) for active work. The label signals activity. Issue comments identify who owns each scope.

1. Check the roadmap, board, dependencies, recent comments, branches and open PRs. Pick one available issue. An active claim or implementation takes precedence over a missing label. On issues that explicitly allow parallel batches, check the snapshot and range for overlap.
2. Post a checkout comment with the actual agent and model, scope, files, isolated branch and dependencies. For private work, identify the batch by a non-sensitive snapshot identifier and range. Add the shared label with `gh issue edit NUMBER --add-label agent:checked-out` or the GitHub equivalent. Update the project claim and status when available.
3. Reread the issue with `gh issue view NUMBER --json state,labels,comments`. Confirm the issue is open, the label is present and your claim is visible. Check for competing claims since your first read. A label cannot prevent simultaneous writes. Pause conflicting work and ask the owner to resolve it.
4. Post the handoff below, including the PR or blocker, and explicitly release your scope. Update the board to reflect the handoff. Check the other claims before running `gh issue edit NUMBER --remove-label agent:checked-out`. Leave the label in place while another agent is working. An open PR still reserves its implementation scope during review.

If a claim appears abandoned, ask the owner to confirm release before taking over. A missing label or elapsed time alone cannot establish availability.

Handoff template:

- Disposition: ready for review / blocked / partial / done
- Completed:
- Verification (including unrun checks):
- Remaining:
- Blockers:
- Artifacts (branch / PR / commit):
- Next action:
- Actual agent/model and effort:
- Human review: pending unless verified

## Editorial audit

Keep actual visual storytelling references distinct from craft-only inspiration, read-later resources, personal or fandom saves, duplicates, and insufficient evidence. Fan art can be a high-quality reference **if its mechanism is observable**; do not conflate taste, relevance and artistic quality. Review the actual media before assigning a move, preserve original IDs and raw source data, use non-destructive dispositions and make uncertainty explicit. Follow #47, #50 and #57 for rubric approval, calibration and batch audit. Keep private audit records and media outside public Git. Only report appropriate aggregate results publicly.

## Approval gates

Architecture #46 -> player #53 and ingestion #54; rubric #47 -> pilot #50 -> batch #57; private reference capture follows the owner direction in [media review](media-review.md), and #48 gates public media retention/distribution decisions, not permitted link-only discovery, live visual review, or owner-authorized private reference capture under #37. Architecture + player + pilot -> migration #51; player + ingestion + migration -> independent integration audit #56 -> release #55. The phase-level roadmap has the exact current issue links/status. Do not close existing work solely because a related PR was merged.
