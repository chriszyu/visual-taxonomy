# Visual Taxonomy architecture decision · Portable libraries

**Proposed for [#46](https://github.com/chriszyu/visual-taxonomy/issues/46).** Independent review by a second provider and explicit owner acceptance are required before implementation. The [current app](../../../README.md#try-it) uses the existing data and export formats.

A library should survive changing computers, switching agents and uninstalling Visual Taxonomy. A designer can point a local launcher at a folder, inspect a proposed import, accept selected changes and browse the result offline. They can also read the files in another tool.

## Three tiers

```mermaid
flowchart TB
  subgraph explorer["Explorer · Presentation"]
    E["Layouts, Brief, filters and details"]
  end
  subgraph analyzer["Analyzer · Intelligence"]
    A["Source skills → local measurement → interpretation → review"]
  end
  subgraph core["Core · Knowledge"]
    C["Taxonomy, rubric, validators and library access"]
  end
  E -->|Read or submit edits| C
  A -->|Submit reviewed changes| C
  C <-->|Validate and persist| L[("User-owned folder")]
  style explorer fill:#101f34,stroke:#579afb,color:#ffffff
  style analyzer fill:#0d2727,stroke:#2ec4aa,color:#ffffff
  style core fill:#282116,stroke:#e3ac4a,color:#ffffff
```

The folder is shared data. Core owns the format. Analyzer and Explorer can each run without the other. Only the local storage adapter writes files. The browser receives a projection of the active library. Agents operate on an explicitly selected scope.

## Where the existing player couples data to the UI

| Today | Proposed boundary |
| --- | --- |
| `loadCoreData` fetches fixed taxonomy and reference files. Archive loading caches another file globally. | A legacy adapter retains curated data and archive behavior. A folder adapter reads one selected library. Open validates a complete snapshot before switching. |
| `normalizeRef` can invent an ID and drop unknown moves. Import review shows at most 60 records. | Validate durable IDs and move links before normalization. Page through the entire incoming set. Report every rejection. |
| A single browser key holds local saves. Cached profiles use reference IDs. | Scope storage and caches to the active library and revision. Cancel obsolete reads and discard late callbacks. Clear pins, filters, archive data and image URLs on a successful switch. |
| The private host advertises a slug index via `X-Preview-Media`. Preview links are associated with reference objects. | Keep this adapter for legacy data. Resolve portable media by validated relative name through the selected library only. |
| Export JSON uses the displayed dataset and copies record fields, including notes. | Label selection exports explicitly. Back up the entire saved revision regardless of filters. Require a separate reviewed public export. |
| The six-axis story profile, glyphs, colors and Brief scoring assume specific intents. | Pin taxonomy 2.0.0 in V1. Revisit custom axes only with a compatible renderer and scoring specification. |

## Local access and ownership

Use the existing no-build web UI and a loopback launcher. The launcher selects one external library directory, checks the host and origin, and serves only application assets, projected records and allowed media. Require a per-session capability for writes and reject cross-site requests. Bind the session to its root. Never expose a raw directory, a credential, an absolute path or the review log to browser requests. Keep private requests out of caches and logs. Bundle required assets locally and resolve external source links only on user action.

This reuses the local preview pattern and allows controlled filesystem writes. A hosted folder picker would add browser permission and persistence dependencies. A PWA adds cache invalidation and private-data retention concerns. Desktop packaging adds signing and release maintenance. Reconsider packaging in #55 after testing onboarding. The public demo remains a separate static build with cleared samples.

- **Save.** Core accepts a change set against an expected library ID and revision. Recheck both under an exclusive lock. Reject stale edits. Stage affected files, validate the resulting snapshot, keep a recoverable copy of the prior revision and journal the transaction. Flush files and the parent directory (`fsync`) before replacing them, and publish the incremented manifest last. Readers acquire a shared lock and verify no uncommitted transaction journal is present (or read a revisioned snapshot directory swapped atomically) so in-place multi-file updates never expose torn snapshots. (`scripts/import_previews.py` already applies `flock` and `fsync` in PR #99.) On restart restore the prior snapshot if publication failed, or verify the committed revision and finish cleanup. Report success only after durable commit. Handle read-only folders and full disks visibly.
- **Own.** Keep one folder outside the checkout and app installation. Browser state is disposable. Original source files stay where the owner put them. Copy approved portable derivatives into the folder. A missing original cannot be reconstructed from a thumbnail. Show missing files and backup coverage before export. A user can copy or remove the library independently of the application.
- **Back up.** Snapshot one complete committed revision including review history, local media and a copy of the pinned `taxonomy.json` (plus format docs). Restore to a new directory, verify integrity against the bundled taxonomy and resolve conflicts before selecting it. Preserve the library ID for a restore. Issue a fresh ID for a deliberate fork. Bind caches to a fresh session even with the same ID.
- **Share.** A selection export is private by default. A public export starts empty and validates against `$defs/public_export`. Preview an explicit allowlist of cleared items, `public_id`, `title`, accepted `technique_ids`, `medium`, `credit`, safe public `url` and separately approved derivatives. Reject `notes`, `collection`, `provenance`, `restrictions`, internal `id`, paths, raw analysis, credentials and review history. Generate public IDs and check for secrets and identifying metadata before publishing. Permission to collect, analyze and redistribute are separate decisions. Third-party works retain their rights.

## File and interface proposal

The [Draft 2020-12 schema](schema.json) validates the root manifest. Each named definition below validates its own JSON document. The [accent](examples/accent/) and [motion](examples/motion/) folders show two independent collections. UTF-8 JSON files are inspectable offline.

| File | Contract and ownership |
| --- | --- |
| `manifest.json` | Exact format and taxonomy versions, stable library ID, display title, monotonic revision, declared resources and optional `excluded_ids` for reversible do-not-use exclusions (#84). Reject unsupported versions with migration guidance. |
| `references.json` | Required array under `$defs/references`. An empty array starts a library. Preserve ordered sources, the user's prose and accepted move IDs. The first move is primary. Empty moves mean pending or unclassified. Keep these accessible in the library queue without guessing a graph position. |
| `media/thumbnails/`, `media/previews/` | Optional relative stills (`.webp`, `.avif`, `.png`, `.jpg`, `.jpeg` — aligned with `scripts/preview.mjs`). Degrade to the other size or a link-only entry when missing. Report the problem and retain the record. |
| `analysis/visual.json` | Optional `$defs/visual` array keyed by `(id, source_field)` where `source_field` defaults to `"thumbnail"` and may be `"preview"` for preview-only records. Store the sampled image's SHA-256 and algorithm version. Recompute stale values; omit fully transparent images where `describePixels` returns `null`. Use the family order, weights, five tone bands and normalized means from [describePixels](../../../js/visual.js). Record sampling method in the algorithm ID. |
| `analysis/storytelling.json` | Optional `$defs/storytelling` array keyed by unique `proposal_id` (allowing competing proposals from multiple reviewers/models for the same `id` side-by-side). Stores `library_revision`, source `revision` and `media_digest` (required whenever `scope != "missing"`) for mechanical staleness detection. Only a reviewed decision promotes a suggestion into accepted moves. |
| `review/editorial.jsonl` | Optional private, append-only events validated by `$defs/review_event` per the [editorial rubric](../../editorial-review.md). Requires `reference_id` (plus optional `platform` alongside `source_id`) so human overrides join reliably across multi-source references and re-runs. A later run cannot overwrite a human correction. |

Generate opaque IDs once and preserve them across renames. Reference identity is the pair of library ID and reference ID. Reject duplicate keys, duplicate IDs within a file, orphan analysis, unknown moves and missing declared JSON. Use the pinned taxonomy to validate links. Keep the last valid library open on error. Identify the document, record and failed rule locally. Never silently substitute a sample library.

Ship the supported taxonomy with the local launcher for offline use. Include its versioned JSON and format documentation alongside the library in a full backup so a reader can interpret move IDs after uninstalling the software. On restore compare the snapshot against the supported version before opening it. Preserve incompatible copies for explicit conversion.

Validate media names against the schema, walk every relative path component to reject any symlink (internal or external), open with `O_NOFOLLOW`, verify `S_ISREG` and `st_nlink == 1` (rejecting hardlinks and non-regular files), verify canonical containment at open time and check decoded image type, dimensions and resource limits. Treat external URLs only as links validated by `$defs/safe_url` (HTTP(S) without embedded credentials or signed query tokens such as `X-Amz-Signature`, `sig`, `token`, or `access_token`). Never accept a path from an agent as a filesystem capability.

### Core operations

- `open(root)` returns an opaque session, immutable normalized snapshot, revision and warnings. Only the launcher sees the root. The legacy adapter exposes today's reference shape to the existing graph.
- `validate(snapshot)` returns errors and warnings with record IDs. `commit(session, expectedRevision, changes)` revalidates and returns the saved revision or a recoverable error. `export(session, revision, mode, selection)` distinguishes backup, private selection and public output.
- Migrate on a copy. Inventory legacy entries, browser additions, archive records and private preview mappings separately. Preserve stable IDs, creator, source URLs, provenance, original frontmatter, review outcomes and unmapped fields in a restricted migration ledger. Map known old move IDs explicitly. Hold ambiguous duplicates, unknown moves and missing IDs for review. Report mapped, missing, duplicate, invalid and excluded totals. Compare both collections after a dry run and verified restore before cutover. #51 owns migration.

### Analyzer operations

A source skill handles permitted discovery and selection. An existing agent can follow a Markdown task brief or call a local CLI. Source-specific logic ends at the [batch manifest](examples/batch.json), validated by `$defs/batch` (supporting optional `reference_id`, plus `sha256` and `scope` on non-unavailable items for idempotent retries and evidence checks). A package contains `manifest.json`, declared stills under `media/` and a generated private `report.json` with per-item results and counts. The example shows the manifest alone.

| Source | Evidence to retain |
| --- | --- |
| Instagram / Muse | Stable post ID, source, creator, slide or timestamp, observed frame versus partial cover |
| Pinterest | Pin ID, board, original attribution and destination when available. Preserve uncertainty about authorship. |
| Local folder | User-selected files, stable local source IDs and digests. Keep original paths private. |
| Web | Allowed source URL, credit, viewport or frame and acquisition restrictions. Follow the [media review](../../media-review.md). |

A new batch can enter with zero move assignments. Existing Muse ZIPs follow the [legacy checks](../../private-previews.md) including known slug, creator, source and move. Preserve selection status. Never use a fallback cover as evidence of timing. Validate every archive member and size before writing. Skip gated material and record unavailable sources for follow-up.

Use a durable private checkpoint keyed by library, batch, platform, source ID and locator. Reuse identical retries, flag changed bytes for review and keep separate source links for identical artwork. A changed crop can convey a different mechanism. Resume pending items after interruption. Serialize imports. Allow an external scheduler to set cadence, for example every 30 minutes. Respect source limits and pause on access denial. A completed item requires a committed revision or a recorded disposition.

**Proposed CLI for #54.** `vt init <library>` creates an empty folder. Use `vt scan <source> --library <library>`, then `vt analyze <library>`, `vt review <library>`, `vt validate <library>`, `vt export <library> --mode backup` and `vt explore <library>`. Mutations support a dry run. A resumable job returns an ID, counts, per-item outcomes and validation errors through `--json`. Failed validation returns a nonzero exit code. These commands are design examples.

Skills for individual analysis, batch processing, re-review and curation share one request containing scoped evidence, reference ID, revision, taxonomy and rubric versions. Local code computes dimensions, digests, palette and tonal distribution. Agents return evidence, confidence, a proposed editorial event and candidate moves. Validate both schema and editorial eligibility. Preserve drafts privately until accepted. Require explicit approval of the provider, items and fields before any external processing. Offline work can stop after measurement and resume with another reviewer. Later model adapters and local MCP tools use the same operations and permission checks.

## Verification and adoption

From the repository root, use an isolated Python 3.10+ environment with Pillow 10+ and `jsonschema[format]>=4.18,<5`. The proposal checker is a fixture test, separate from the future runtime validator.

```sh
python3 -B docs/proposals/library-v1/check.py -v
python3 -B -m unittest discover -s tests -p 'test_import_previews.py'
node --test tests/*.test.mjs
```

The fixtures exercise schema validation, ID isolation, move links, two-source attribution, unclassified intake, unsafe paths, missing and stale media, and ZIP transport to a new directory. Legacy importer tests cover real synthetic ZIP processing and retries. The fixture ZIP round trip tests file portability only.

### Independent review brief

Before adopting #46, have a second provider inspect this proposal, the schema, both example folders and the existing importer. Use only public synthetic inputs. Trace a new unclassified item through review and a private backup. Try a path escape, a stale write during import, a retry after a crash, a conflicting move suggestion, and restoration without an account or the original machine. Identify where the design would lose provenance or expose data. Report severity, evidence, proposed changes and an accept or revise recommendation on #46. Record disagreements and the owner's decision there.

### Implementation after approval

Route work through [#45](https://github.com/chriszyu/visual-taxonomy/issues/45).

1. Core #64 tests interruption at each save step, concurrent revisions, invalid paths, backups and independent offline restore.
2. Explorer #53 switches between the two folders without source edits, verifies isolation of saves and filters, checks legacy layouts, keyboard and mobile interaction, and exports all references while Images only is active.
3. Analyzer #54 and #65–66 exercise legacy and fresh intake, repeated and interrupted jobs, unavailable evidence, provider changes, human overrides and opt-in boundaries. Use the approved calibration before bulk classification.
4. Migration #51 and integration #56 verify recovery on another computer, private-data exclusion, removal of the application while retaining files, and cleared onboarding before #55. API and MCP follow in #67–68.
