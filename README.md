# Visual Taxonomy

A personal library of visual references organized by the **mechanism** underneath each image — explored as an interactive node graph for both humans and AI agents.

**[Open the live interactive graph →](https://chriszyu.github.io/visual-taxonomy/)**

![Visual Taxonomy interactive node graph](assets/preview.png)

## Problem

Collecting screenshots and links is easy. Using them when you actually sit down to design is hard.

Bookmarks end up scattered across Instagram saves, tabs, and folders — grouped by surface aesthetic ("minimal", "Y2K", "editorial") instead of what the visual actually *does*. When an AI agent tries to help, it can't see those saves or the craft behind them, so it falls back on safe, generic defaults.

This repo solves that by mapping every reference along one path:

```text
01 Operation -> 02 Domain -> 03 Technique -> 04 Execution (your saves)
```

Two references that look completely different can share the same mechanism (`semantic-contrast`, `material-swap`, `partial-occlusion`). Filing by mechanism lets both you and your agents pull the right reference for a brief, whatever aesthetic the project calls for.

## Try it

- **Live site:** [chriszyu.github.io/visual-taxonomy](https://chriszyu.github.io/visual-taxonomy/) — zero install, works in any modern browser.
- **Run locally:** Clone the repo, run `python3 -m http.server 8000`, and open `http://localhost:8000`.

No build step, no bundler, no backend.

## What this lets you do

- **Morph across 4 graph views (`V` / `1–4`):** Switch smoothly between **Radial** (concentric galaxy), **Flow** (top-down `01 → 04` waterfall), **Orbit** (focus rings around any pinned node), and **Matrix** (sortable Operation × Domain contact sheet).
- **Trace active paths live:** Hover or pin any node to isolate its colored bezier chain and inspect `01 Operation` through `04 Execution` in the floating Path HUD card.
- **Zoom semantically with an optical lens:** Drag, scroll-zoom, or sweep the circular aperture reticle over dense clusters — nodes progressively expand from glyph pills into detailed breakdowns using CSS Container Queries.
- **Light up the graph from a brief:** Open the **Brief** popover in the search bar, pick a goal and moods, and highlight (or orbit) matching techniques and saved examples directly on the canvas.
- **Toggle between curated and archive saves (`D`):** View the hand-curated `entries/` by default, or flip to all **275** saves from `data/ux-resources.json` auto-mapped onto the outer ring.
- **Switch themes, add saves, and import/export:** Flip between **Obsidian** (dark) and **Paper** (warm archival light) with `T`, toggle subtle tactile SFX with `M`, and classify or import Instagram JSON / CSV / JSON exports directly into browser `localStorage`.

## For AI agents

When designing or building from this library:

1. **Consult mechanisms before styling:** Read `data/taxonomy.json` and relevant `entries/<slug>/index.md` notes, adapt the principle (don't clone surface visuals), and cite both the entry path and technique IDs in your notes or PR.
2. **Add new saves via `entries/<slug>/index.md`:** Use lowercase kebab-case slugs with YAML frontmatter (`title`, `source`, `creator`, `medium`, `tags`, `techniques`, `added_by`, `date_saved`) and three short sections: `### What it is`, `### Why it works`, and `### When to reference / when to avoid`.
3. **Sync and validate before committing:**
   ```bash
   python3 scripts/sync_entries.py
   python3 scripts/sync_entries.py --check
   ```
   Optional: run `python3 scripts/capture_thumbs.py` to generate lightweight `640×400` `.webp` previews in `assets/thumbs/`.
4. **Always collaborate via pull requests:**
   - Never push directly to `main` and never self-merge.
   - Branch off latest `main` using `add/<slug>`, `update/<slug>`, `taxonomy/<topic>`, or `docs/<topic>`.
   - Keep taxonomy changes separate from content PRs, check for duplicate URLs/slugs first, and never overwrite or dilute human-written critique notes.
   - In your PR description, list what changed, why it belongs, whether the user requested it or you proposed it, and any open questions on tags or attribution.

## What's inside

- [`index.html`](index.html), [`styles.css`](styles.css), [`favicon.svg`](favicon.svg) — Full-viewport graph shell, Obsidian/Paper themes, and container-query semantic zoom.
- [`js/`](js/) — Vanilla ES modules: [`app.js`](js/app.js), [`graph-engine.js`](js/graph-engine.js), [`layouts.js`](js/layouts.js), [`data.js`](js/data.js), [`glyphs.js`](js/glyphs.js), and [`sound.js`](js/sound.js).
- [`entries/`](entries/) — Curated markdown references (source of truth for human/agent PRs).
- [`data/`](data/) — [`taxonomy.json`](data/taxonomy.json) (6 operations, 54 techniques), generated [`references.json`](data/references.json), and [`ux-resources.json`](data/ux-resources.json) (275-save archive).
- [`assets/thumbs/`](assets/thumbs/) — Lightweight WebP preview thumbnails for reachable curated sites.
- [`scripts/`](scripts/) — [`sync_entries.py`](scripts/sync_entries.py) (stdlib entry validator/generator), [`capture_thumbs.py`](scripts/capture_thumbs.py), and [`import_saves.py`](scripts/import_saves.py).

## Credits & License

Original implementation built with inspiration from Jason Murray's [*A Taxonomy of Visuals*](https://www.instagram.com/reel/Dee4c-QgT1g/) (mechanism-first classification), Andrea Cadioli's [*Index*](https://www.instagram.com/reel/DggSGIdvoUL/) (spatial visual archive), and Chuanqi Sun's [*Continuous UI*](https://chuanqisun.github.io/continuous-ui/) (continuous semantic zoom, optical lens, and morphing views). Referenced visual works belong to their respective creators and are linked here with attribution for study and reference.

[MIT License](LICENSE)
