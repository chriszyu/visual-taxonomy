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
added_by: human # or agent name/identifier
date_saved: YYYY-MM-DD
---
```

Follow with three concise sections:

- **What it is** — 1–2 sentences of context describing the artifact and its domain.
- **Why it works** — Specific craft and visual observations: proportions, hierarchy, typography, color, motion, pacing, or restraint. Avoid generic praise like "clean" or "modern" without stating what creates that effect.
- **When to reference / when to avoid** — Practical boundaries so agents synthesize principles into appropriate contexts rather than applying a look blindly.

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
