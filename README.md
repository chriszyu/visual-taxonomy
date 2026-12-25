# visual-taxonomy

A curated library of visual sources and design references maintained for both human curation and AI agents.

## Purpose

This repository serves two roles:

1. **Personal archive:** A public, durable place to collect visual sources the owner has liked, saved, and wants to revisit — across interfaces, typography, layouts, motion, color systems, editorial and graphic design, interaction details, and more.
2. **Visual reference for agents:** A structured library that AI agents can consult while designing and building, grounding creative decisions in concrete, taste-vetted examples instead of vague adjectives.

## The Problem We Are Solving

- **Scattered inspiration:** Saved references tend to fragment across browser bookmarks, screenshots, social saves, and local folders. They are hard to search systematically and invisible to agents.
- **Generic agent defaults:** Without concrete visual grounding, agents fall back on safe, clichéd patterns — or require repetitive verbal prompting to hit a consistent bar of craft.
- **Lost context ("the why"):** A raw screenshot or link rarely explains *why* a reference stands out — the specific hierarchy, spacing, typography, pacing, contrast, or restraint worth studying, and where those choices break down.
- **Uncoordinated agent contributions:** When multiple agents add or refine references without a shared protocol, they introduce duplicates, inconsistent formatting, bloated assets, or unintentional edits to human curation.

## Library Structure & Entry Conventions

This starter convention keeps entries lightweight, readable, and easy to parse. Structural refinements are welcome via dedicated taxonomy PRs.

Each entry lives in its own directory using a lowercase kebab-case slug:

```text
entries/<slug>/
├── index.md          # Metadata and critique notes
├── preview.webp      # Optional lightweight visual asset
└── detail.png        # Optional cropped detail or state shot
```

For example: `entries/linear-issue-list/index.md`.

### Entry Format

Start `index.md` with YAML frontmatter:

```yaml
---
title: "Reference Title"
source: "https://example.com/canonical-url"
creator: "Designer, Studio, or Product"
medium: web # e.g. web, mobile, typography, editorial, motion, brand, illustration, 3d
tags: [layout, typography, dark-mode]
techniques: [semantic-contrast, chromatic-opposition] # technique ids from data/taxonomy.json (see Technique Taxonomy)
source_post: "https://example.com/where-it-was-saved" # optional: the post/save the reference came from
added_by: human # or agent name/identifier
date_saved: YYYY-MM-DD
---
```

Follow with three concise sections:

- **What it is** — 1–2 sentences of context describing the artifact and its domain.
- **Why it works** — Specific craft and visual observations: proportions, hierarchy, typography, color, motion, pacing, or restraint. Avoid generic praise like "clean" or "modern" without stating what creates that effect.
- **When to reference / when to avoid** — Practical boundaries so agents synthesize principles into appropriate contexts rather than applying a look blindly.

## Technique Taxonomy

Entries are classified by the **underlying technique** — the mechanism doing the work — rather than by aesthetic. A reference filed under "Y2K" or "surrealism" only resurfaces when something looks similar; a reference filed under the mechanism resurfaces when a brief needs that mechanism, whatever it looks like. Every technique sits on a path:

```text
Operation -> Domain -> Technique -> What it communicates
```

- **Operations** — what the image is trying to do: *Differentiate, Infer, Emphasize, Connect, Transform, Reveal*.
- **Domains** — where the mechanism operates: *Feature* (formal properties: scale, colour, texture, light), *Semantic* (meaning, symbols, language, categories), *Cultural* (shared codes, rituals, eras, identity).
- **Techniques** — 54 named mechanisms (semantic contrast, partial occlusion, material swap, data made visible…), each with a definition, what it communicates, when to use it, what to watch out for, and a brief-to-visual prompt to try. The taxonomy lives as data in `data/taxonomy.json`; that file is the source of truth, and technique `id` values must stay unique and stable because entries reference them.

### How Entries and the Taxonomy Connect

- **Tag the mechanism, not just the look:** each entry's frontmatter carries `techniques: [technique-id, ...]` referencing ids in `data/taxonomy.json`, alongside the free-form `tags`. Two or three techniques per entry is the right grain; if none fit honestly, say so in the entry notes instead of forcing a tag.
- **Cite the mechanism too:** when an entry informs your work, cite the technique ids alongside the entry path (for example, `entries/fine-acts/index.md` — `chromatic-opposition`), so the reasoning travels with the reference.
- **Run it backwards:** start from what a brief needs to communicate, pick an operation, walk down to techniques, then pull the entries tagged with those techniques. That is the brief-to-visual direction the taxonomy exists for.
- **Taxonomy changes stay separate:** adding or redefining techniques is a `taxonomy/<topic>` PR, per the workflow below — never folded silently into a content PR.

### Inspiration & Credit

This layer merges two publicly shared concepts:

- **Jason Murray's "Taxonomy of Visuals" reel** (@jason_swet, <https://www.instagram.com/reel/Dee4c-QgT1g/>) — classifying visuals by technique/mechanism rather than look, along an operation -> domain -> technique path.
- **Andrea Cadioli's "Saved Index" reel** (@theblondecadio, <https://www.instagram.com/reel/DggSGIdvoUL/>) — turning Instagram saves into a categorised, zoomable index where related images gather together. Here that idea is bent toward mechanism: saves are filed by technique, so they resurface by what they *do*, not just what they look like.

This is an **original, independent implementation** written for this repository. It is not Jason Murray's taxonomy and not Andrea Cadioli's Saved Index; it reproduces neither creator's material beyond the publicly stated starting fragments (operations such as Differentiate/Infer; domains Semantic/Cultural/Feature; techniques such as semantic contrast and complementary pairing), uses none of their code or branding, and is not affiliated with or endorsed by either of them. All definitions, examples, seed classifications, and code here were written from scratch.

## The App

The repository ships a small static app over the same data — no build step, no dependencies, works offline. Light/dark follows the system setting; system font stack; no external requests.

**Option A — just open it:**

```text
open index.html        # or double-click the file
```

**Option B — serve it** (recommended if you edit the data):

```text
python3 -m http.server
# then visit http://localhost:8000
```

- **Browse taxonomy** — walk operation -> domain -> technique in columns; click a technique for its detail panel (definition, what it communicates, use when, watch out, example prompt, and which saves use it). Search filters techniques by keyword across the whole taxonomy.
- **Your saves by technique** — seed references from a real saves collection (each with resource link, source post, creator, notes, technique tags, and provenance — whether the link was stated in the caption or found by search), merged with anything you add or import. Filter by operation or technique; clicking a technique tag anywhere in the app filters this view to matching saves. Export downloads seeds plus your references as one JSON file.
- **Brief translator** — pick a goal/operation, add mood words, optionally paste a line from the brief. It suggests technique paths ranked by fit, each with its reasoning and a prompt to try — and a **From your saves** section surfaces your classified references that already use those techniques, so a brief starts from your own archive.
- **Add / import saves** — classify a reference by hand (title, resource URL, source post, creator, notes, technique tags), or import a whole collection:
  - an **Instagram data-export saved-posts JSON** — in Instagram, Accounts Center -> Download your information -> Saved, choose JSON format, then import the saved-posts file;
  - a **CSV** with title/name and url columns (e.g. a UX resources table; `resource_name`/`resource_url`, notes, creator, source post, provenance and category columns are recognised);
  - this app's own **exported references JSON** (round-trip).

  On import, technique tags are **suggested by transparent keyword matching** against the taxonomy (technique name, definition, what it communicates, use-when, moods, plus a small synonym list in `app.js`), with the matched words shown for each suggestion. You review, untick, or add techniques before anything is saved. Imported and hand-classified references live in your browser's `localStorage` and merge with the seeds everywhere.
- **Command-line import** — `scripts/import_saves.py` (Python 3, standard library only) converts an Instagram saved-posts export, a CSV, or an exported references JSON into `data/references.json` format, with the same keyword-based technique suggestions as the web import:

```text
python3 scripts/import_saves.py saved_posts.json -o data/references.json
python3 scripts/import_saves.py resources.csv -o data/references.json --append
python3 scripts/import_saves.py --help
```

  `--append` merges into the existing output instead of replacing it (existing ids are kept). Suggested tags land in `technique_ids` with the matched words in `suggested_from_keywords` — review them before treating the file as classified truth.
- **Heuristic tagging, honestly** — import suggestions are keyword overlap, not image understanding. They are deliberately transparent (matched words are shown) and deliberately conservative, but they will miss mechanisms that are only visible in the image and occasionally suggest a neighbour technique. The review step exists for this reason.
- **localStorage limits** — references you add or import live only in the browser you added them in. Export JSON to move or back them up; there is no account, sync, or server. Seed classifications are judgement calls: some seeds are tools or reference texts rather than single visuals, and their notes say when the technique fit is loose instead of forcing it.
- **The full link table** — `data/ux-resources.csv` is the complete 275-row UX resources table built from the owner's saved collection (274 records with an external link; InVision DSM is blank because it shut down), and `data/ux-resources.json` is the same table as structured JSON. Each JSON record carries `external_url` (the resource itself), `source_post_url` (the saved post it came from), `provenance` (stated in the post vs found by search), and `image_link_url`. The original table had no image URLs, so `image_url` is empty rather than invented: add a thumbnail/preview URL there and the app renders that image wrapped in a link to `image_link_url` — the external resource first, falling back to the source post. The app's importer also reads this JSON shape (and the CSV) directly. Known stale links from the 2026-12-15 link-health check (Magician, Mesh Gradients, Font Scale, Clickable) are flagged per-record in `link_status` instead of being silently dropped.
- **Embedded snapshots** — `index.html` contains copies of `data/taxonomy.json` and `data/references.json` so the app works when opened as a file (browsers block `fetch` of local JSON from `file://`). When served over http, the app loads the data files directly, so edits show up on reload. If you change the data and still want `file://` use to reflect it, re-embed the JSON into the `taxonomy-embedded` / `references-embedded` script blocks in `index.html`.

### GitHub Pages

The app is plain static HTML/CSS/JS with no build step, so it can be published as a GitHub Pages site as-is. Once this branch is merged to `main`: repository **Settings → Pages → Build and deployment → Deploy from a branch**, branch `main`, folder `/ (root)`. The site then serves at `https://chriszyu.github.io/visual-taxonomy/` and updates on every push to `main`. Nothing in the app needs a server; imported/classified references still live in each visitor's own browser `localStorage`, so the public page shows the taxonomy and seed references, not anyone's private imports.

## Repository Map

```text
visual-taxonomy/
├── entries/              # one directory per reference: <slug>/index.md (+ optional preview assets)
├── data/
│   ├── taxonomy.json     # the technique taxonomy as data — the source of truth
│   ├── references.json   # seed classified references (saves by technique)
│   ├── ux-resources.csv  # the full 275-row UX resources table (all saved links, with provenance)
│   └── ux-resources.json # the same table as JSON: external_url + source_post_url per record
├── index.html            # the app: page + embedded snapshots of taxonomy & seed references (file:// use)
├── styles.css            # all styling, light/dark via prefers-color-scheme
├── app.js                # browse / saves / translator / import / classifier (vanilla JS)
├── scripts/
│   └── import_saves.py   # CLI importer: Instagram export / CSV -> references.json
├── README.md
├── LICENSE               # MIT
└── .gitignore
```

## Instructions for Agents

### Using This Library as a Reference

- **Browse before building:** Inspect existing `entries/` and tags before starting visual, UI, or creative work.
- **Synthesize, do not clone:** Study the annotated principles and craft details, then adapt them to the problem, brand, and constraints at hand rather than copying surface styling verbatim.
- **Cite your references:** When an entry informs your work, reference its exact path (for example, `entries/<slug>/index.md`) in design notes, specs, or PR descriptions.

### Collaboration Guidelines

- **Human taste is ground truth:** Never delete, overwrite, or dilute owner-written critique notes unless explicitly instructed. You may propose additions or clarifying observations in a PR, keeping existing judgments intact.
- **Check for duplicates first:** Search existing `entries/` and open PRs by canonical URL, creator, and slug before adding a new entry.
- **Attribution & lightweight assets:** Always include the canonical source URL and creator credit. Keep committed media web-optimized and small (prefer WebP, AVIF, or compressed PNG); avoid giant raw videos or unattributed bulk dumps.
- **Keep taxonomy changes separate from content additions:** Do not silently rename folders, restructure categories, or reformat unrelated entries inside a content PR. Propose structural or taxonomy changes in their own dedicated PR with a clear rationale.
- **Play nicely with other agents:** Always branch from the latest `main`, keep diffs narrowly scoped to avoid merge conflicts, and avoid touching unrelated files.

### Branching & Pull Request Workflow

- **Never push directly to `main`.** All agent contributions go through a pull request.
- **Branch naming** (branched from an up-to-date `main`):
  - `add/<slug>` — adding a new visual source
  - `update/<slug>` — refining notes, tags, or assets on an existing entry
  - `taxonomy/<topic>` — proposing taxonomy, tag, or structural changes
  - `docs/<topic>` — updating documentation or contributor guidelines
- **PR scope:** Keep each PR to one entry or a small, cohesive group of entries.
- **PR description checklist:**
  - **What changed:** entry paths, canonical source URLs, and creator attribution.
  - **Why it belongs:** the specific visual signal it adds and how it complements existing entries.
  - **Origin:** state whether the addition was requested directly by the user or proposed proactively by an agent (mark proactive additions clearly as suggestions for curation).
  - **Review notes:** call out any open questions on tags, asset size, or attribution.
- **Do not self-merge:** Leave PRs open for human review unless the repository owner explicitly asks you to merge.

## Attribution

All referenced visual works remain the property of their respective creators. Sources are linked and archived here with attribution strictly for study, design reference, and inspiration.
