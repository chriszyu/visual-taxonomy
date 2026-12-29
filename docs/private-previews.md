# Private visual previews

The current Explorer can display approved previews for known references using this workflow. Back up the external media directory and original batch manifests separately from browser exports. The [proposed Analyzer intake](proposals/library-v1/#analyzer-operations) also covers new, unclassified sources. Use the legacy ZIP format below with the current importer.

GitHub Pages continues to serve public metadata and any thumbnails already tracked by Git. The private app uses the same graph and an independent media index. It does not change the interview deck, share its credentials or require a public bucket.

## Local review

Use Node 22.12+ and an external media directory.

```sh
node scripts/preview.mjs ../private-media
```

Open [Radial](http://127.0.0.1:8732/), [Matrix](http://127.0.0.1:8732/?view=matrix) or [the whole collection](http://127.0.0.1:8732/?all). The toolbar starts on **Images only**. Press D to toggle **All**. Older `?sample` links also open Images only. Use 1 and 4 to switch between Radial and Matrix, hover to inspect a save, click to pin and click the selected image again to expand. Dragging pans the field. Use the palette beside Brief for color, lightness and saturation. Esc returns to the graph.

This preview uses a local filesystem adapter, trusts processes on this computer and binds only to 127.0.0.1. Do not tunnel it. It rejects foreign host headers and cross-site browser requests. Its internal test credential never goes to the browser. Closing the process stops the preview.

## Media handoff

Use [Muse issue #25](https://github.com/chriszyu/visual-taxonomy/issues/25) for the initial ten editorial choices. Match the slug and source post against data/references.json. A recommendation is not an image. Check the actual slide or frame and its attribution before including it. Store original files, source notes and signed links outside Git and outside the served directory.

### Import a reviewed Muse batch

Use Python 3.10+ with Pillow 10+ and WebP support. Keep ZIPs in a separate folder outside the checkout and the served media directory. Inspect the images and manifest together before using `--write`. The command checks the metadata against curated entries. Only a visual review can tell whether the image shows the work.

```sh
python3 scripts/import_previews.py --media ../private-media ../incoming/batch.zip
python3 scripts/import_previews.py --media ../private-media --write ../incoming/batch.zip
```

The first command validates without writing. Both accept multiple ZIPs. Each ZIP needs a flat `manifest.json` keyed by exact image filename, with one still JPEG, PNG or WebP per slug. Each record supplies `slug`, `creator`, `instagram_url` (or `source_url`), `move`, `selection_status` (`observed` or `partial`), `dimensions` as `[width, height]` and `format` as `JPEG`, `PNG` or `WEBP`. Keep unavailable entries out of the ZIP. Retain the original manifest separately for the distinction between inspected selections and fallback covers.

For a mixed batch, pass `--slug first-save --slug second-save` to both commands to import only those reviewed entries. The importer checks the ZIP inventory and validates the selected images. A missing requested slug stops the import before any files are written. Omitting the option imports every entry.

The importer checks every batch before writing, rejects unknown slugs and public-image conflicts, reuses identical files and refuses to overwrite different ones. Run one import at a time. It updates the index after writing the pairs. Refresh the local graph to see them. Only the external directory changes.

Run the importer tests with `python3 -B -m unittest discover -s tests -p 'test_import_previews.py'`. They use synthetic images in a temporary directory.

### Manual preparation

For each approved image, create two WebP files with a shared composition. Fit the small version within 160 × 160 pixels and the larger one within 800 × 800, without upscaling. Keep the relative paths flat. For example, the external directory could contain

```text
index.json
saved-index-small.webp
saved-index-large.webp
```

Example index

```json
{
  "slugs": ["saved-index"]
}
```

The slugs list names private image pairs. An optional `excludedIds` list holds reversible do-not-use decisions keyed by stable record ID (matching the portable ID syntax `^[a-z0-9][a-z0-9_-]{0,127}$`, for example `["save-example", "ux-resource-001"]`). Keep it outside Git. Excluded records are omitted from Explorer datasets, search results, Brief matches, counts, and normal JSON exports while keeping underlying source records recoverable (removing an ID and reloading restores both the record and its private preview). Images only includes every available public and private preview, ignoring any legacy `sample` list. Radial adds staggered rings as the collection grows. In Matrix each save appears under its first assigned move while its links to other moves remain intact. An unavailable index falls back to the public dataset. Saves with failed previews drop out of Images only and remain available in All. Private paths live outside exported records.

The image view adapts spatial-index and zoom-as-navigation from [Saved Index](../entries/saved-index/index.md), visual-metaphor from [Taxonomy of Visuals](../entries/taxonomy-of-visuals/index.md) and object-constancy-morph from [Continuous UI](../entries/continuous-ui/index.md).

## Cloudflare staging

The [Worker](../worker/index.mjs) gates the whole private copy with HTTPS Basic authentication for one reviewer. Use username `preview` and a separate random ASCII password with at least 32 characters stored as the Worker secret `PREVIEW_PASSWORD`. Use a private browsing window and close it to end the browser's Basic authentication session. There is no account management or in-app logout. Without the secret the Worker fails closed.

1. From a fresh checkout run `node scripts/preview.mjs --build` to copy only the public application files to a fresh dist directory. Inspect the result before deploying. The public Pages app still needs no build.
2. Bind a dedicated private R2 bucket to MEDIA as described in [Cloudflare’s R2 reference](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/). Leave public bucket access disabled. Upload only the WebP pairs, then index.json. Original videos stay outside the bucket.
3. The [Worker configuration](../wrangler.jsonc) runs authentication before static asset routing and leaves public routes and preview URLs off. Set the secret and select a dedicated HTTPS hostname before exposing a route. Keep [Worker-first routing](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/) enabled.
4. Verify denial for signed-out root, manifest and direct media requests, then verify the authenticated image view, failed image fallback, and clean JSON export. Repeat signed out in a new browser profile. Local adapter tests do not validate deployed R2 permissions or DNS.

Run `python3 scripts/sync_entries.py --check` and `node --test tests/*.test.mjs` for repository checks.
