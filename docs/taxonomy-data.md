# Taxonomy data contract

This is the published **Core** vocabulary used by the Explorer and Analyzer. The [portable library proposal](proposals/library-v1/) has its own format version and synthetic examples. Its draft schemas describe collection files separately from the canonical taxonomy. Continue to use the current taxonomy schema for published data.

The canonical [taxonomy.json](../data/taxonomy.json) describes how to select visual storytelling techniques by **intent → decision route → move**. The [static text index](../taxonomy/index.html) is generated from it; the interactive graph uses the same source.

## Machine-readable use

- [JSON Schema (Draft 2020-12)](../data/taxonomy.schema.json) describes the structure. Fetch the versioned taxonomy separately; the `version` field currently identifies the taxonomy content contract.
- `operations[]`: storytelling intents, with a question, definition, cues, story beats and recommended sequences.
- `operations[].domains[]`: decision routes, including a `choose_when` criterion.
- `operations[].domains[].techniques[]`: stable move IDs, definitions, communicative intent, triggers, avoid-when redirects, visual intensity, beats, pairings, sequencing, example prompts and moods.
- `pairs_with[].id`, `sequence.before[]`, `sequence.after[]` and intent sequence `steps[]` point to technique IDs. Select a move by its mechanism and context, not merely aesthetic similarity.

For example, a brief requiring people to grasp a large archive at a glance can start with `orient → spatial → spatial-index`. Read its trigger, avoid-when rule and pairings before using it. Cite the taxonomy version and technique ID in design notes.

## Validate and update

1. Edit canonical `data/taxonomy.json`, keeping IDs stable and updating the version for meaningful contract changes.
2. Run `python3 scripts/generate_taxonomy_index.py` then `python3 scripts/generate_taxonomy_index.py --check`. It checks for duplicate IDs, unresolved technique links and stale index output.
3. With the optional Python `jsonschema` package installed, validate structure: `python3 -m jsonschema -i data/taxonomy.json data/taxonomy.schema.json`.
4. Keep the taxonomy and schema compatible; record breaking changes and new fields in release notes, and do not reuse existing IDs with a new meaning.
5. For an immutable dataset snapshot, link to a reviewed commit SHA or release tag, rather than treating `main` as a fixed version.

Curated reference notes live under `entries/`; `data/references.json` is generated with `scripts/sync_entries.py`. These records are separate from the taxonomy contract. The MIT license applies to the original project; third-party visual works remain subject to their creators' rights. This index includes only the canonical taxonomy, not private previews or third-party media.
