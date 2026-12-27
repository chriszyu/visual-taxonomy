# Visual Taxonomy

A machine-readable visual storytelling taxonomy and interactive design reference library for designers and AI agents. Organize visual references by the **mechanism** underneath each image, then choose techniques by intent, decision route and move.

**[Open the live interactive graph →](https://chriszyu.github.io/visual-taxonomy/)** · [Read the static taxonomy index](https://chriszyu.github.io/visual-taxonomy/taxonomy/) · [Data contract](docs/taxonomy-data.md)

![Visual Taxonomy interactive node graph](assets/preview.png)

## Problem

Collecting screenshots and links is easy. Using them when you actually sit down to design is hard.

Bookmarks end up scattered across Instagram saves, tabs, and folders — grouped by surface aesthetic ("minimal", "Y2K", "editorial") instead of what the visual actually *does*. When an AI agent tries to help, it can't see those saves or the craft behind them, so it falls back on safe, generic defaults.

This repo solves that by mapping every reference along one visual storytelling decision path:

```text
01 Intent (storytelling verb) -> 02 Decision Route (choose_when) -> 03 Move -> 04 Execution (your saves)
```

Six storytelling verbs (**Orient · Focus · Contrast · Progress · Reveal · Connect**) split into **12 decision routes** and **36 concrete moves**—each tagged with **triggers**, **avoid-when redirects**, **story beats**, **visual intensity** (*Minimal / Balanced / Loud*), **complementary pairings**, and **Before → Move → After sequences**. Filing by storytelling intent lets both you and your AI agents decide *when to use what*, whatever aesthetic the project calls for.

## Try it

- **Live site:** [chriszyu.github.io/visual-taxonomy](https://chriszyu.github.io/visual-taxonomy/) — zero install, works in any modern browser.
- **Run locally:** Clone the repo, run `python3 -m http.server 8000`, and open `http://localhost:8000`.

The public app needs no build step, bundler or backend. See [Private visual previews](docs/private-previews.md) to review local images or stage a separate authenticated Worker with R2.

## What this lets you do

- **Morph across 4 graph views (`V` / `1–4`):** Switch smoothly between **Radial** (concentric galaxy), **Flow** (top-down `01 → 04` waterfall), **Orbit** (focus rings around any pinned node), and **Matrix** (sortable Intent × Decision Route contact sheet).
- **Trace active paths and open dossiers** by hovering over a node to highlight its path, clicking to pin it, then clicking again to inspect it. Scroll to zoom, press `Esc` to return to the graph or `R` to reset the view.
- **Route a brief directly to moves:** Open **Brief** from the bottom toolbar, pick an Intent, Story Beat, Visual Intensity (*Minimal / Balanced / Loud*), and moods to light up matching moves and saved examples on the canvas. Remove filters above the toolbar one at a time or use **Clear all**. Reopen Brief to inspect the ranked moves. Search operates within the active brief.
- **Filter saves (`D`)** with **Images only** (default) or **All**. All combines curated entries, browser saves and the deduplicated archive. Search (`F`) and Brief use the selected collection. In Matrix the sort button orders groups by taxonomy, save count or brief match.
- **Appearance** starts in dark mode. Use the sun or moon beside mute to switch between dark and muted gray light modes. The browser remembers your choice.
- **Sound** starts on Subtle after your first interaction. Press `M` to mute or unmute.
- **Share** opens Add save, Import saves and Export JSON. Added and imported saves stay in this browser. Export downloads the selected collection, including saves outside the current search highlights.

## For AI agents

Start with the [canonical taxonomy data](data/taxonomy.json), its [JSON Schema](data/taxonomy.schema.json) and [data contract](docs/taxonomy-data.md). The generated [text index](taxonomy/index.html) exposes the intent → decision route → move hierarchy without JavaScript. Run `python3 scripts/generate_taxonomy_index.py --check` when editing taxonomy content.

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

- [`index.html`](index.html), [`styles.css`](styles.css), [`favicon.svg`](favicon.svg) — Full-viewport graph with container-query semantic zoom.
- [`js/`](js/) — Vanilla ES modules: [`app.js`](js/app.js), [`graph-engine.js`](js/graph-engine.js), [`canvas-renderer.js`](js/canvas-renderer.js), [`layouts.js`](js/layouts.js), [`data.js`](js/data.js), [`glyphs.js`](js/glyphs.js), and [`sound.js`](js/sound.js).
- [`entries/`](entries/) — Curated markdown references (source of truth for human/agent PRs).
- [`data/`](data/) — [`taxonomy.json`](data/taxonomy.json) (6 storytelling intents, 12 decision routes, 36 moves), generated [`references.json`](data/references.json), and [`ux-resources.json`](data/ux-resources.json) (275-row archive, deduplicated against curated and local saves at load time).
- [`assets/thumbs/`](assets/thumbs/) — Lightweight WebP preview thumbnails for reachable curated sites.
- [`scripts/`](scripts/) — [`sync_entries.py`](scripts/sync_entries.py) (stdlib entry validator/generator) and [`capture_thumbs.py`](scripts/capture_thumbs.py).

## Credits & License

Original implementation built with inspiration from Jason Murray's [*A Taxonomy of Visuals*](https://www.instagram.com/reel/Dee4c-QgT1g/) (mechanism-first classification), Andrea Cadioli's [*Index*](https://www.instagram.com/reel/DggSGIdvoUL/) (spatial visual archive), Chuanqi Sun's [*Continuous UI*](https://chuanqisun.github.io/continuous-ui/) (continuous semantic zoom, optical lens, and morphing views), and visual storytelling frameworks from Bruce Block (*The Visual Story*), Molly Bang (*Picture This*), Marcos Mateu-Mestre (*Framed Ink*), Scott McCloud (*Understanding Comics*), Walter Murch (*Rule of Six*), Christopher Alexander (*A Pattern Language*), and Segel & Heer (*Narrative Visualization*). Referenced visual works belong to their respective creators and are linked here with attribution for study and reference.

[MIT License](LICENSE)
