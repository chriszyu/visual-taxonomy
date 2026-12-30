# Visual Taxonomy

**A decision-first visual storytelling library for designers and AI agents.**

Organize visual references by **why they work**, not just how they look. Browse 131 curated live-site examples across four interactive graph views, filter by storytelling brief or color and lighting, or read the canonical JSON and static text index directly. Zero install, zero npm dependencies, no build step.

**[Play with the Demo Site ▶](https://chriszyu.github.io/visual-taxonomy/)** · [Static taxonomy index](https://chriszyu.github.io/visual-taxonomy/taxonomy/) · [Data contract](docs/taxonomy-data.md)

<a href="https://chriszyu.github.io/visual-taxonomy/">
  <img src="assets/preview.png" alt="Visual Taxonomy interactive Radial graph showing 131 curated design references with optical reticle, pinned preview, hover comparison, and filter toolbar." width="1440">
</a>

<sub>Public demo references are curated from Httpster, A1.gallery, Siiimple, Hoverstat.es, Dead Simple Sites, and independent studios — original creators retain all rights.</sub>

## Why this exists

Collecting inspiration is easy. Using it when you sit down to design is hard.

References end up scattered across bookmarks, open tabs, and folders with no shared structure. When an AI agent tries to help, it cannot see what you have collected or the craft behind it, so it falls back on generic defaults.

Visual Taxonomy maps every reference along a single decision path:

```text
01 Intent (storytelling verb) ->
02 Decision Route (choose_when) ->
03 Move (trigger, avoid-when, pairings) ->
04 Execution (curated references & your saves)
```

Six storytelling verbs (**Orient · Focus · Contrast · Progress · Reveal · Connect**) branch into **12 decision routes** and **36 concrete moves**. Each move carries **triggers**, **avoid-when redirects**, **story beats**, **visual intensity** (*Minimal / Balanced / Loud*), **complementary pairings**, and **Before → Move → After sequences**. The public library includes **131 curated live-site references** covering all 36 moves.

## Get started with your Instagram saves

No coding required — everything stays private in your browser.

1. **Download your saves from Instagram:**
   Open Instagram → **Settings** → **Accounts Center** → **Your information and permissions** → **Download your information** → select **Saved** and choose **JSON** format. When the download arrives, unzip it and find `saved_posts.json`.
2. **Import them into Visual Taxonomy:**
   Open the [live interactive library](https://chriszyu.github.io/visual-taxonomy/), click the **Share** button on the bottom toolbar → **Import saves**, and pick `saved_posts.json`. Review the suggested moves, then click **Save selected**. Your saves stay in your browser (`localStorage`) — nothing is uploaded.
   *(Tip: If you add saves with no images, press **`D`** to switch from **Images only** to **All** so they appear right away.)*
3. **Or let AI sort them for you first:**
   Paste this starter prompt into ChatGPT, Claude, or Gemini and attach your `saved_posts.json` (or a handful of screenshots/links):

   ```text
   Help me turn my Instagram saves into a personal Visual Taxonomy library.

   1. Read the 36 storytelling moves here:
      https://chriszyu.github.io/visual-taxonomy/data/taxonomy.json
   2. Look through my attached saved_posts.json (or screenshots/links).
   3. Skip memes, recipes, errands, and "watch later" posts that aren't visual
      storytelling references.
   4. For each real visual reference, write:
      - title: short, clear name
      - creator: handle or studio name
      - url: the post or project link
      - technique_ids: 1–2 matching IDs from taxonomy.json (leave [] if you
        can't actually see the visual — never guess)
      - notes: 1 plain-English sentence on why it works
   5. Return a downloadable JSON array I can drop straight into
      Share -> Import saves on https://chriszyu.github.io/visual-taxonomy/
   ```

4. **Design using your own taste:**
   Once your library is loaded, click **Share → Export library JSON** and paste this into any AI chat:

   ```text
   I'm making: [DESCRIBE YOUR PROJECT — e.g. a calm portfolio landing page,
   a launch teaser reel, a poster for a coffee shop].

   Using the taxonomy (https://chriszyu.github.io/visual-taxonomy/data/taxonomy.json)
   and my attached visual-taxonomy-references.json:
   1. Pick 2–3 storytelling moves whose trigger fits my goal (and note what to
      avoid from avoid_when).
   2. Pull the closest matching saves from my own collection and explain what
      mechanism to borrow — without copying their look.
   3. Turn that into a short visual direction I can start from.
   ```

## What you can do

- **Switch across 4 morphing views (`V` / `1–4`):** Move between **Radial** (compact elliptical rings), **Flow** (top-down `01 → 04` waterfall), **Orbit** (focus rings around any pinned item), and **Matrix** (contact sheet grouped by **Story** or **Color**).
- **Inspect with the orange crosshair:** Hover any thumbnail to see its name and a larger preview beside the cursor while tiles stay anchored in place. Drag anywhere on the canvas to pan; scroll or pinch to zoom.
- **Pin and compare side by side:** Click a thumbnail to pin a preview at the bottom right (with lock-on brackets, a tether line, and a **×** dismiss button), then hover other thumbnails to compare. Click the pinned preview again (or press `Enter`) to open the full-stage dossier with the 6D storytelling profile, lighting distribution, moves, notes, and source links. Press `Esc` to return to your previous camera position, or `R` to reset.
- **Explore by story:** Click any Intent, Decision Route, or Move label to highlight related references (including secondary tags) without moving the camera. Click it again or press `Esc` to clear.
- **Filter with Search (`F`), Brief, and Color/Lightness:** Search by subject, tone, intent, route, or technique from the bottom toolbar. Open the **3-line Brief icon** to choose an Intent, Story Beat, Visual Intensity, and moods, or click the **palette icon** to filter by color family, lightness, and saturation. Brief filters apply as you select options or type. Use **View matching moves** to see ranked techniques and **Done** to close the panel. Active filters appear as removable chips above the toolbar with live match counts.
- **Compare in Orbit (`3`):** Pin an item and switch to Orbit to see rings regroup around it at your current zoom — shared moves with similar palettes on the inner ring, shared moves next, and similar palettes across different stories on the outer ring.
- **Group Matrix (`4`) by Story or Color:** Switch between **Story** (fixed taxonomy order) and **Color** (color families by row across **Muted**, **Balanced**, and **Vivid**).
- **Manage local saves & sound (`M`):** Toggle subtle audio feedback with `M`, and open **Share** to add a local save, import JSON/CSV, or export your library (`localStorage`, synced across tabs of the same site).

## Try it locally

```sh
git clone https://github.com/chriszyu/visual-taxonomy.git
cd visual-taxonomy
python3 -m http.server 8000 --bind 127.0.0.1
```

Open `http://localhost:8000`. No bundler, framework, or backend is required.

## For AI agents

Before contributing, follow [AGENTS.md](AGENTS.md) and the [checkout protocol](docs/project-coordination.md#claim-and-handoff). Verify your claim comment and the `agent:checked-out` label on GitHub before editing.

Start with the machine-readable [taxonomy](data/taxonomy.json), its [JSON Schema](data/taxonomy.schema.json), the curated [references catalog](data/references.json), the [data contract](docs/taxonomy-data.md), and [`llms.txt`](llms.txt). The generated [static text index](taxonomy/index.html) exposes the full Intent → Decision Route → Move hierarchy without JavaScript.

Use the [editorial rubric](docs/editorial-review.md) and [media review](docs/media-review.md) for evidence and permission decisions.

1. **Read the mechanism before styling:** Inspect `data/taxonomy.json` and relevant `entries/<slug>/index.md` notes, adapt the principle rather than cloning surface visuals, and cite both the entry path and technique IDs.
2. **Add curated saves via `entries/<slug>/index.md`:** Use lowercase kebab-case slugs with YAML frontmatter (`title`, `source`, `creator`, `medium`, `tags`, `techniques`, `added_by`, `date_saved`) and three sections: `### What it is`, `### Why it works`, and `### When to reference / when to avoid`.
3. **Validate before committing:**
   ```sh
   python3 scripts/sync_entries.py
   python3 scripts/sync_entries.py --check
   node --test tests/*.test.mjs
   ```
   When editing `data/taxonomy.json`, also run `python3 scripts/generate_taxonomy_index.py` and `python3 scripts/generate_taxonomy_index.py --check`.
4. **Optional discovery & preview helpers:**
   - `python3 scripts/collect_gallery_urls.py --audit` — audits and collects deduplicated outbound creator URLs from open curated web galleries (honoring `robots.txt`, no media mirroring).
   - `node scripts/capture_gallery_viewports.mjs --snapshot <file> --out-dir <dir> --log <file.jsonl>` — resumable headless viewport capture worker for external private storage (respects `robots.txt`, isolated browser contexts, aggregate-only stdout).
   - `python3 scripts/capture_thumbs.py --slug <slug>` — captures `640×400` preview thumbnails into `assets/thumbs/` (WebP via Pillow, or JPEG via macOS `sips` + Chrome fallback).
5. **Collaborate via pull requests:** Branch off latest `main` (`add/<slug>`, `update/<slug>`, `taxonomy/<topic>`, `docs/<topic>`), never push directly to `main`, never self-merge, keep taxonomy edits separate from content PRs, and preserve human-written critique notes.

## What's inside

- [`index.html`](index.html), [`styles.css`](styles.css), [`favicon.svg`](favicon.svg) — Full-viewport graph interface with container-query semantic zoom.
- [`js/`](js/) — Vanilla ES modules: [`app.js`](js/app.js), [`graph-engine.js`](js/graph-engine.js), [`canvas-renderer.js`](js/canvas-renderer.js), [`layouts.js`](js/layouts.js), [`data.js`](js/data.js), [`category-highlight.js`](js/category-highlight.js), [`visual.js`](js/visual.js), [`previews.js`](js/previews.js), [`dom-cards.js`](js/dom-cards.js), [`dossier.js`](js/dossier.js), [`glyphs.js`](js/glyphs.js), and [`sound.js`](js/sound.js).
- [`entries/`](entries/) — 131 curated live-site markdown references (source of truth for public demo entries).
- [`data/`](data/) — [`taxonomy.json`](data/taxonomy.json) (6 intents, 12 routes, 36 moves), [`taxonomy.schema.json`](data/taxonomy.schema.json), and generated [`references.json`](data/references.json).
- [`taxonomy/index.html`](taxonomy/index.html), [`llms.txt`](llms.txt), [`sitemap.xml`](sitemap.xml) — Static text index and public discovery metadata.
- [`assets/thumbs/`](assets/thumbs/) — 131 `640×400` JPEG/WebP preview thumbnails for curated public sites.
- [`scripts/`](scripts/) — [`sync_entries.py`](scripts/sync_entries.py), [`generate_taxonomy_index.py`](scripts/generate_taxonomy_index.py), [`collect_gallery_urls.py`](scripts/collect_gallery_urls.py), [`capture_gallery_viewports.mjs`](scripts/capture_gallery_viewports.mjs), [`capture_thumbs.py`](scripts/capture_thumbs.py), [`import_previews.py`](scripts/import_previews.py), and [`preview.mjs`](scripts/preview.mjs).
- [`docs/`](docs/) — [`taxonomy-data.md`](docs/taxonomy-data.md), [`editorial-review.md`](docs/editorial-review.md), [`media-review.md`](docs/media-review.md), [`private-previews.md`](docs/private-previews.md), [`project-coordination.md`](docs/project-coordination.md), and [`proposals/library-v1/`](docs/proposals/library-v1/).
- [`worker/index.mjs`](worker/index.mjs), [`wrangler.jsonc`](wrangler.jsonc) — Optional Basic-auth Cloudflare Worker for private R2 preview staging.
- [`tests/`](tests/) — Node test suite (`node --test tests/*.test.mjs`, including `capture_gallery_viewports.test.mjs`) and Python unit tests (`test_collect_gallery_urls.py`, `test_import_previews.py`, `test_scripts.py`).

## Private libraries & roadmap

Today, added and imported saves live in your browser for the site origin where you added them. Use **Share → Export library JSON** to back up your saves (including personal notes and source links), or **Share → Export current results** to export only matching saves in the active view. If browser storage becomes unreadable, editing pauses and **Share → Download recovery copy** preserves the raw data.

To keep personal thumbnails outside Git, see [Private visual previews](docs/private-previews.md) (`node scripts/preview.mjs ../private-media`) and the optional Basic-auth Cloudflare Worker. Follow the [roadmap (#45)](https://github.com/chriszyu/visual-taxonomy/issues/45) and the [portable user-owned library architecture proposal (#46)](https://github.com/chriszyu/visual-taxonomy/issues/46) for the upcoming folder-based Core / Analyzer / Explorer workflow.

## Credits & License

Built with inspiration from Jason Murray's *A Taxonomy of Visuals* (mechanism-first classification), Andrea Cadioli's *Index* (spatial visual archive), Chuanqi Sun's [*Continuous UI*](https://chuanqisun.github.io/continuous-ui/) (continuous semantic zoom, optical lens, and morphing views), and visual storytelling frameworks from Bruce Block (*The Visual Story*), Molly Bang (*Picture This*), Marcos Mateu-Mestre (*Framed Ink*), Scott McCloud (*Understanding Comics*), Walter Murch (*Rule of Six*), Christopher Alexander (*A Pattern Language*), and Segel & Heer (*Narrative Visualization*). Referenced visual works belong to their respective creators and are linked here with attribution for study and reference.

[MIT License](LICENSE)
