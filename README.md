# Visual Taxonomy

**Your references. Your knowledge. Your data.**

Explore how an image guides attention, builds tension, or reveals something new. Browse the public collection or run Visual Taxonomy locally. Add your own saves in the browser and export them as readable JSON.

**[Open the live interactive library →](https://chriszyu.github.io/visual-taxonomy/)** · [Read the static taxonomy index](https://chriszyu.github.io/visual-taxonomy/taxonomy/) · [Data contract](docs/taxonomy-data.md)

<a href="https://github.com/user-attachments/assets/a30eff0a-5563-4ab1-8743-6f26b6bbb02d">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/preview.png">
    <img src="assets/showreel.webp" alt="Watch a portrait open in the graph, reveal its storytelling profile, and stay pinned as related images gather in Orbit and Matrix groups the library by color.">
  </picture>
</a>

**[Watch the 19-second showreel](https://github.com/user-attachments/assets/a30eff0a-5563-4ab1-8743-6f26b6bbb02d)** · Recorded with 646 local image previews. The public library shows a smaller selection.

The reel features [Sun and Moon (2019)](entries/anatofinnstark-sun-and-moon-2019/index.md) and [Look Ever Further Ahead](entries/francouebourdin-look-further-ahead/index.md).

## Who controls your library?

**Today**, added and imported saves live in this browser for the site where you added them. Use **Share → Export library JSON** on that site to download your browser saves, curated entries and deduplicated archive, even with filters active or in Images only. **Export current results** includes just the matching saves in the active dataset. Both can contain personal notes and source links. Keep a separate copy of your media.

Use HTTPS or localhost for editing. Changes sync between tabs of the same site. If the browser cannot save a change, retry after freeing space or allowing site storage. If some records are unreadable, editing pauses. Use **Share → Download recovery copy** to keep the original data before attempting repairs. See [private previews](docs/private-previews.md) for local setup.

**Proposed in [#46](https://github.com/chriszyu/visual-taxonomy/issues/46)**, a folder you choose will hold your references, images, notes and reviewed analyses. You’ll be able to move that folder between computers, switch AI providers, and keep the collection after uninstalling the app. You decide what an agent may inspect and what to share. Original creators retain their rights.

## How the three tiers fit together

| Tier | Available today | Proposed next |
| --- | --- | --- |
| **Explorer** · Presentation | Radial, Flow, Orbit, Matrix, search, Brief and visual filters | Open and switch between independent libraries |
| **Analyzer** · Intelligence | Browser color sampling, keyword suggestions, capture scripts and a reviewed Muse ZIP importer | Source skills, a local CLI, evidence-based classification and resumable batches |
| **Core** · Knowledge | Versioned taxonomy, schema and curated entries | Portable library format, validation, backups and recovery |

For example, a cinematographer could collect stills from a folder, ask an agent to flag shots where lighting directs attention, review those suggestions and browse the accepted examples in Matrix. The [architecture proposal and synthetic libraries](docs/proposals/library-v1/) describe that workflow. Follow [the roadmap](https://github.com/chriszyu/visual-taxonomy/issues/45) for implementation and review.

## Why this exists

Collecting inspiration is easy. Using it when you sit down to design is hard.

References end up scattered across Instagram saves, open tabs, and folders with no shared structure. When an AI agent tries to help, it cannot see what you have collected or the craft behind it, so it falls back on generic defaults.

Visual Taxonomy keeps your references in one place and maps each one along a single decision path:

```text
01 Intent (storytelling verb) -> 
02 Decision Route (choose_when) -> 
03 Move -> 
04 Execution (your saves)
```

Six storytelling verbs (**Orient · Focus · Contrast · Progress · Reveal · Connect**) branch into **12 decision routes** and **36 concrete moves**. Each move carries **triggers**, **avoid-when redirects**, **story beats**, **visual intensity** (*Minimal / Balanced / Loud*), **complementary pairings**, and **Before → Move → After sequences**. You can browse visually to spark ideas, and agents can read the exact same files to make grounded design choices.

## Try it

- **Live site:** [chriszyu.github.io/visual-taxonomy](https://chriszyu.github.io/visual-taxonomy/) — zero install, runs in any modern browser.
- **Run locally:** Clone the repo, run `python3 -m http.server 8000 --bind 127.0.0.1`, and open `http://localhost:8000`. Browser saves are specific to the address and port you use.

The public app needs no build step, bundler, or backend. See [Private visual previews](docs/private-previews.md) to review local external thumbnails via `node scripts/preview.mjs ../private-media` (`http://127.0.0.1:8732/`) or stage a separate authenticated Cloudflare Worker with R2.

## What you can do

- **Switch across 4 graph views (`V` / `1–4`):** Move between **Radial** (compact elliptical rings), **Flow** (top-down `01 → 04` waterfall), **Orbit** (focus rings around any pinned item), and **Matrix** (contact sheet grouped by **Story** or **Color**).
- **Follow the orange crosshair:** The outer ring marks the area under the lens. The inner arcs rotate continuously across the canvas and stay still with reduced motion enabled. Dragging restores the hand cursor. Touch screens use the existing gestures.
- **Browse images at any zoom:** Drag anywhere on the canvas to pan. Hover an image and scroll or pinch to zoom. In every view, hover a thumbnail to see its name and a larger preview beside the cursor. The tiles stay in place. Click or tap to pin a preview at the bottom right, then hover other images to compare. A line connects the thumbnail to the top-left corner of the pinned image. Use **×** above the image to dismiss the pin while keeping your filters and zoom. Select another image to switch, or click empty space to clear the selection. Click the pinned preview or its thumbnail again (or press `Enter`) to fill the stage and see the storytelling profile, notes, lighting distribution, moves, and source links. Press `Esc` to return to your previous camera view, or `R` to reset. With the stage focused, use arrow keys to step through eligible items.
- **Explore by story:** Click any Intent, Decision Route, or Move label to highlight related saves (including secondary tags) without moving the camera. Click it again or press `Esc` to clear. Within each move, Radial, Flow, and Matrix order previews by color family and lightness.
- **Route a brief & search (`F`):** Search by subject, tone, intent, route, or technique (including secondary tags) from the bottom toolbar (`Search subject, tone, technique…`). Click the **3-line filter icon** beside search to open **Brief** and pick an Intent, Story Beat, Visual Intensity, and moods to highlight matching moves and saves. Dimmed nonmatches stay in place and remain inert. Your search appears alongside the active filter chips above the toolbar. The save count reflects all active filters. Remove any chip to clear just that filter, or use **Clear all**.
- **Filter by color and lighting:** Click the **palette icon** next to the Brief filter to filter by color family, lightness, and saturation. Image Details also shows shadow, midtone, and highlight distribution sampled locally in memory from same-origin thumbnails.
- **Compare in Orbit:** Pin an image and switch to **Orbit** (`3`). The selected thumbnail sits at the center. Hover a surrounding thumbnail to compare it with the pinned preview without moving the rings. Selecting another image brings it to the center and rearranges the rings around it at your current zoom. From the center out, rings group saves with shared storytelling moves and similar palettes, shared moves, and similar palettes across different stories.
- **Group Matrix by Story or Color:** In Matrix (`4`), use the menu beside the Matrix icon to switch between **Story** (fixed taxonomy order) and **Color** (color families in rows, from **Muted** to **Balanced** to **Vivid**, with unsampled saves in **Unclassified**).
- **Images-only default (`D`):** The toolbar opens on entries with visual previews (`Images only`). Press `D` (or add `?all` to the URL) to view the full collection of curated entries, browser saves, and the deduplicated archive.
- **Sound & share:** Mute or unmute subtle sound with `M`, and open **Share** for **Add save**, **Import saves** (JSON/CSV), and both export options. Import review shows up to 60 records per page. **Save selected** applies to every page. Expand **Import report** to check which rows were saved or skipped, including duplicate IDs.

## For AI agents

Before contributing, follow [AGENTS.md](AGENTS.md) and the [checkout protocol](docs/project-coordination.md#claim-and-handoff). Verify your claim comment and the `agent:checked-out` label on GitHub before editing.

Use the [editorial rubric](docs/editorial-review.md) and [media review](docs/media-review.md) for evidence and permission decisions. The [proposed Analyzer workflow](docs/proposals/library-v1/#analyzer-operations) covers source skills, the CLI and later API and MCP integrations. The commands below work with the current repository.

Start with the machine-readable [taxonomy](data/taxonomy.json), its [JSON Schema](data/taxonomy.schema.json), the [data contract](docs/taxonomy-data.md), and [`llms.txt`](llms.txt). The generated [static text index](taxonomy/index.html) exposes the full Intent → Decision Route → Move hierarchy without JavaScript.

When designing or contributing from this library:

1. **Read the mechanism before styling:** Inspect `data/taxonomy.json` and relevant `entries/<slug>/index.md` notes, adapt the principle rather than cloning surface visuals, and cite both the entry path and technique IDs.
2. **Add curated saves via `entries/<slug>/index.md`:** Use lowercase kebab-case slugs with YAML frontmatter (`title`, `source`, `creator`, `medium`, `tags`, `techniques`, `added_by`, `date_saved`) and three sections: `### What it is`, `### Why it works`, and `### When to reference / when to avoid`.
3. **Validate before committing:**
   ```bash
   python3 scripts/sync_entries.py
   python3 scripts/sync_entries.py --check
   node --test tests/*.test.mjs
   ```
   When editing `data/taxonomy.json`, also run `python3 scripts/generate_taxonomy_index.py` and `python3 scripts/generate_taxonomy_index.py --check`.
4. **Optional discovery & preview helpers:**
   - `python3 scripts/collect_gallery_urls.py --audit` — audits and collects deduplicated outbound creator URLs from open curated web galleries (honoring `robots.txt`, no media mirroring).
   - `python3 scripts/capture_thumbs.py --slug <slug>` — captures `640×400` preview thumbnails into `assets/thumbs/` (WebP via Pillow, or JPEG via macOS `sips` + Chrome fallback).
5. **Collaborate via pull requests:** Branch off latest `main` (`add/<slug>`, `update/<slug>`, `taxonomy/<topic>`, `docs/<topic>`), never push directly to `main`, never self-merge, keep taxonomy edits separate from content PRs, and preserve human-written critique notes.

## What's inside

- [`index.html`](index.html), [`styles.css`](styles.css), [`favicon.svg`](favicon.svg) — Full-viewport graph interface with container-query semantic zoom.
- [`js/`](js/) — Vanilla ES modules: [`app.js`](js/app.js), [`graph-engine.js`](js/graph-engine.js), [`canvas-renderer.js`](js/canvas-renderer.js), [`layouts.js`](js/layouts.js), [`data.js`](js/data.js), [`category-highlight.js`](js/category-highlight.js), [`visual.js`](js/visual.js), [`previews.js`](js/previews.js), [`glyphs.js`](js/glyphs.js), and [`sound.js`](js/sound.js).
- [`entries/`](entries/) — Curated markdown references (source of truth for human and agent PRs).
- [`data/`](data/) — [`taxonomy.json`](data/taxonomy.json) (6 intents, 12 routes, 36 moves), [`taxonomy.schema.json`](data/taxonomy.schema.json), generated [`references.json`](data/references.json), and [`ux-resources.json`](data/ux-resources.json) (deduplicated archive).
- [`taxonomy/index.html`](taxonomy/index.html), [`llms.txt`](llms.txt), [`sitemap.xml`](sitemap.xml) — Static text index and public discovery metadata.
- [`assets/thumbs/`](assets/thumbs/) — `640×400` JPEG/WebP preview thumbnails for reachable curated sites.
- [`scripts/`](scripts/) — [`sync_entries.py`](scripts/sync_entries.py), [`generate_taxonomy_index.py`](scripts/generate_taxonomy_index.py), [`capture_thumbs.py`](scripts/capture_thumbs.py), [`collect_gallery_urls.py`](scripts/collect_gallery_urls.py), [`import_previews.py`](scripts/import_previews.py), and [`preview.mjs`](scripts/preview.mjs).
- [`docs/`](docs/) — [`taxonomy-data.md`](docs/taxonomy-data.md) and [`private-previews.md`](docs/private-previews.md).
- [`worker/index.mjs`](worker/index.mjs), [`wrangler.jsonc`](wrangler.jsonc) — Optional Basic-auth Cloudflare Worker for private R2 preview staging.
- [`tests/`](tests/) — Node test suite (`node --test tests/*.test.mjs`) and Python unit tests (`test_collect_gallery_urls.py`, `test_import_previews.py`).

## Credits & License

Built with inspiration from Jason Murray's [*A Taxonomy of Visuals*](https://www.instagram.com/reel/Dee4c-QgT1g/) (mechanism-first classification), Andrea Cadioli's [*Index*](https://www.instagram.com/reel/DggSGIdvoUL/) (spatial visual archive), Chuanqi Sun's [*Continuous UI*](https://chuanqisun.github.io/continuous-ui/) (continuous semantic zoom, optical lens, and morphing views), and visual storytelling frameworks from Bruce Block (*The Visual Story*), Molly Bang (*Picture This*), Marcos Mateu-Mestre (*Framed Ink*), Scott McCloud (*Understanding Comics*), Walter Murch (*Rule of Six*), Christopher Alexander (*A Pattern Language*), and Segel & Heer (*Narrative Visualization*). Referenced visual works belong to their respective creators and are linked here with attribution for study and reference.

[MIT License](LICENSE)
