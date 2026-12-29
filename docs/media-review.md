# Media review for gallery acquisition

Owner direction for #37: private personal reference capture may proceed under the boundaries below. Discovery, live visual review, media retention and distribution are independent decisions; public distribution remains separate.

## Public demo sign-off (2026-12-29)

The owner explicitly authorized separating personal Instagram saves from the public GitHub Pages demo:

- **Removed from public Git (`entries/`, `assets/thumbs/`, `data/ux-resources.json`):** all 1,467 Instagram-linked entries, 34 Instagram-linked thumbnails, and `data/ux-resources.json` (moved reversibly to local `private-library/` outside Git and mounted automatically by `scripts/preview.mjs`).
- **Authorized public demo thumbnails:** clean `640×400` WebP website screenshots in `assets/thumbs/` strictly for the curated non-Instagram public demo set, with gallery provenance recorded in each entry's `source_post`. No Instagram screenshots or personal archive rows are redistributed publicly.

## Public inventory at 5873634

| Cohort | Tracked thumbnails | Public use documented per asset | Proposed disposition |
| --- | ---: | ---: | --- |
| Earlier entries | 56 | 0 verified | Hold further distribution pending review |
| #41 gallery pilot | 14 | 0 verified | Same hold, review first |
| #43 follow-up | 0 added | — | Two metadata records with private previews |

All 70 files have corresponding source links. The repository contains no verified permission record for these exact copies and channels. This is an evidence gap. The MIT software license, attribution, crawl access and publication history each answer different questions.

Reproduce in a clean checkout of the baseline. Keep file-level results private.

1. Intersect `git ls-files assets/thumbs` with files added by `git diff --diff-filter=A --name-only 540ed97^ 540ed97 -- assets/thumbs` to identify the 14. Compare hashes with the pilot commit before relying on an earlier grant. Check `git diff --name-only ed71f1c^1 ed71f1c -- assets entries` for #43.
2. Join every nonempty `image_url` in `data/references.json` to its tracked file, entry and source. Inspect entry text, license and evidence for each copy. Record the digest, owner, permission source, allowed transformations, channels, required credit, expiry, reviewer and decision in a restricted ledger. Mark missing or conflicting evidence unresolved. Recheck on replacement or expiry.
3. Review composites independently. The static preview, animated README preview and linked video expose imagery beyond individual thumbnail paths. Include social previews, attachment hosts and any prior releases in a distribution review. Record explicit approval for each intended audience and verify underlying permissions. A count of files in Git cannot measure all distributed copies.

## Decisions requested

- **Next batch.** The owner authorizes limited screenshots of publicly accessible destinations for personal design research in local private storage or the owner-designated private Drive folder. Individual permission is not a routine prerequisite. Check applicable terms and access restrictions; respect explicit prohibitions, robots directives for automated access, and rate limits. Never bypass access controls or paywalls. Record source and creator where available, review and capture dates, and the intended private use. If a restriction or access issue prevents capture, keep a link-only record and continue. Private storage does not itself establish copyright permission or authorize public use.
- **Existing files.** Recommend reviewing the pilot first, then the earlier 56. Owners can supply evidence for continued display or approve a scoped migration to link-only entries, preserving the original metadata. Until that decision, freeze additions and flag the continuing public exposure. Removal from the current branch would leave prior copies accessible. Deletion, history changes and attachment removal each require separate explicit authorization.
- **Public examples.** Recommend original synthetic samples by default. For any third-party example require evidence covering the exact derivative, repository redistribution, site and any promotional use, plus human sign-off for the proposed files and channels. Keep permission correspondence private. If scope is narrower, restrict use accordingly.

- **Discovery independence.** Discovery and live visual review may proceed independently of media retention; a capture restriction on one reference is not a reason to stop reviewing other accessible references.

## Operating lanes for #37

| Lane | Default |
| --- | --- |
| Discover | Ready: collect permitted public source/destination URLs, deduplicate and record basic factual metadata. Prefer feeds, sitemaps and low-impact requests. |
| Inspect and classify | Ready: use normal permitted browser access to inspect the actual live page, including interactions or motion if observable. Record original concise evidence notes, editorial disposition and supported move tags in the private ledger. A stored screenshot is not required. Gallery descriptions alone are not visual evidence. |
| Persist media | Owner-authorized for private personal reference: limited screenshots of publicly accessible destinations in local private storage or the owner-designated private Drive folder, per **Next batch** above. Respect explicit prohibitions, robots directives for automated access, access controls, paywalls and rate limits; if capture is restricted, keep a link-only record and continue. |
| Distribute or publish | Separate approval: no new public third-party media without appropriate evidence and explicit human sign-off. Private hosting is not automatically authorized by local retention. |

For automated discovery and destination inspection respect applicable site terms, robots directives, access controls and rate limits; no gate or paywall bypass. If automation is denied, use an independently permitted manual path or skip. An accessible page is not by itself permission to copy media. Keep original notes, candidate records and personal selections private; report aggregate progress publicly. Do not infer interaction from a still or classify uninspected candidates. Keep the editorial rubric from #47 in force. Do not retry known rejects without new evidence.

For each batch report discovered, deduplicated, inspected, qualified, link-only, captures attempted/succeeded, and deferred/rejected counts separately. A capture restriction affects only the media lane. No per-site human approval is needed for permitted link-only work or owner-authorized private reference capture.

## Operating procedure for eligible media and approved public changes

1. Keep the candidate list, original captures and review ledger outside the public checkout and serving root. Use a restricted scratch copy for `scripts/capture_thumbs.py` because it writes to `assets/thumbs`. Never push that copy. Review locally, then use the [private preview workflow](private-previews.md) for approved pairs. Treat authenticated hosting as a separate distribution decision.
2. Run the approved editorial review before assigning moves. Keep private selections out of public entries. For an approved public link-only entry check both thumbnail directories and entry-local preview files. The [generator](../scripts/sync_entries.py) discovers these automatically. Regenerate references, run `python3 scripts/sync_entries.py --check`, and compare all media paths and metadata against the approved list.
3. Inspect the staged diff, public build, README, social cards and exported JSON for unexpected files, signed links, private paths and personal selections. Stop on any discrepancy. Use a synthetic manifest and compare exported records before and after registration. The preview map lives outside records, but export copies other fields including notes and imported URLs. Even membership in an Images-only export can disclose a selection. Keep exports private by default.
4. Run `node --test tests/previews.test.mjs`. Check the public app without a private index. Before any hosted rollout, test signed-out denial for private routes and direct media, authenticated access and failed-image fallback. Record aggregate counts on #48 and refer unresolved items to the owner privately.

The owner's private-reference direction applies to new personal research captures. The existing public-file and public-sample decisions are separate and remain unresolved. This clarification authorizes no new public media, deletion, history rewrite, or change in asset distribution.
