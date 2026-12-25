#!/usr/bin/env python3
"""Convert saved references into data/references.json format.

Accepts:
  * an Instagram data-export saved-posts JSON file (Accounts Center >
    Download your information > Saved, JSON format), in its common shapes
    (a top-level array, or an object holding saved_saved_media /
    string_list_data entries with hrefs);
  * a CSV with title/name and url columns (e.g. a UX resources table);
  * this app's own exported references JSON ({"references": [...]}).

Each reference gets suggested technique_ids by transparent keyword matching
against data/taxonomy.json (technique name, definition, what it communicates,
use-when, example prompt and moods). Suggestions are a starting point for
human review, not a classification.

Stdlib only. Examples:
  python3 scripts/import_saves.py saved_posts.json -o data/references.json
  python3 scripts/import_saves.py resources.csv -o data/references.json --append
"""
import argparse
import csv
import hashlib
import json
import re
import sys
from pathlib import Path

STOPWORDS = set(
    "the a an and or of to in on for with is are be this that it its as at by from "
    "your you when what how one two more most other into over under than then so "
    "can could should would will just like make made use using used via per etc "
    "www http https com org net io design designer designers visual visuals image "
    "images website websites site sites page pages tool tools resource resources "
    "free online app apps ui ux".split()
)

# Extra everyday words that point at a technique even when the taxonomy's own
# wording does not use them. A synonym hit scores like a mood hit.
SYNONYMS = {
    "name-as-image": ["typography", "typeface", "lettering", "font"],
    "material-swap": ["ink", "liquid", "water", "glass", "wood", "paper", "clay"],
    "morph-sequence": ["animation", "animated", "generator", "procedural", "bloom", "morph"],
    "motion-trail": ["motion", "scroll", "parallax", "speed"],
    "chromatic-opposition": ["gradient", "palette", "colour", "color"],
    "texture-contrast": ["gradient", "texture", "grain", "shader"],
    "data-made-visible": ["dashboard", "chart", "stats", "analytics", "data"],
    "analogy-diagram": ["map", "diagram", "taxonomy", "index", "categories", "grid"],
    "iconic-silhouette": ["logo", "icon", "silhouette", "mark"],
    "focal-lighting": ["spotlight", "glow", "neon"],
    "ritual-cue": ["ceremony", "tradition", "morning", "coffee"],
    "nostalgia-trigger": ["retro", "vintage", "archive", "film"],
    "visual-pun": ["pun", "joke", "humour", "humor"],
    "shared-ritual": ["community", "together", "shared"],
    "layer-peel": ["unboxing", "layers", "peel"],
    "x-ray-cutaway": ["cutaway", "transparent", "inside", "exploded"],
}


def tokens(text):
    words = re.findall(r"[a-z0-9]+", (text or "").lower())
    out = []
    for w in words:
        if len(w) < 3 or w in STOPWORDS:
            continue
        # crude stemming so "animations" matches "animation"
        for suffix in ("ing", "ed", "es", "s"):
            if w.endswith(suffix) and len(w) - len(suffix) >= 4:
                w = w[: -len(suffix)]
                break
        out.append(w)
    return out


def load_taxonomy(path):
    tax = json.loads(Path(path).read_text(encoding="utf-8"))
    flat = []
    for op in tax["operations"]:
        for dom in op["domains"]:
            for tech in dom["techniques"]:
                name_tokens = set(tokens(tech["name"]))
                body_tokens = set(
                    tokens(
                        " ".join(
                            [
                                tech.get("definition", ""),
                                tech.get("communicates", ""),
                                tech.get("use_when", ""),
                                " ".join(tech.get("moods", [])),
                            ]
                        )
                    )
                )
                flat.append(
                    {
                        "id": tech["id"],
                        "name_tokens": name_tokens,
                        "body_tokens": body_tokens,
                        "moods": set(tech.get("moods", [])) | set(SYNONYMS.get(tech["id"], [])),
                    }
                )
    return flat


def suggest(text, flat, limit=4):
    """Return (technique_ids, matched_keywords) by keyword overlap."""
    words = set(tokens(text))

    def hits(word_set, tech_tokens):
        # exact match, or one token a prefix of the other ("letter" ~
        # "letterforms") so inflected forms still count
        return {
            w
            for w in word_set
            if w in tech_tokens
            or any(len(w) >= 4 and (t.startswith(w) or w.startswith(t)) for t in tech_tokens)
        }

    scored = []
    for tech in flat:
        name_hits = hits(words, tech["name_tokens"])
        body_hits = hits(words, tech["body_tokens"])
        mood_hits = words & tech["moods"]
        score = 3 * len(name_hits) + len(body_hits) + 2 * len(mood_hits)
        if score >= 2:
            scored.append((score, tech["id"], sorted(name_hits | body_hits | mood_hits)))
    scored.sort(key=lambda s: (-s[0], s[1]))
    top = scored[:limit]
    return [t[1] for t in top], sorted({w for t in top for w in t[2]})


def make_id(title, url):
    base = re.sub(r"[^a-z0-9]+", "-", (title or "reference").lower()).strip("-")[:48]
    digest = hashlib.sha1((title + "|" + url).encode("utf-8")).hexdigest()[:8]
    return f"import-{base}-{digest}" if base else f"import-{digest}"


def normalise(raw, flat, provenance):
    title = (raw.get("title") or "").strip()
    url = (raw.get("url") or "").strip()
    if not title and not url:
        return None
    if not title:
        title = url
    notes = (raw.get("notes") or "").strip()
    technique_ids = [t for t in (raw.get("technique_ids") or []) if t]
    matched = []
    if not technique_ids:
        technique_ids, matched = suggest(
            " ".join([title, notes, url]), flat
        )
    ref = {
        "id": raw.get("id") or make_id(title, url),
        "title": title,
        "url": url,
        "source_post": (raw.get("source_post") or "").strip(),
        "creator": (raw.get("creator") or "").strip(),
        "notes": notes,
        "technique_ids": technique_ids,
        "provenance": raw.get("provenance") or provenance,
        "saved_context": (raw.get("saved_context") or "").strip(),
    }
    if matched:
        ref["suggested_from_keywords"] = matched
    return ref


def walk_instagram(node, found):
    """Collect {title, url, timestamp} from string_list_data shapes."""
    if isinstance(node, dict):
        sld = node.get("string_list_data")
        if isinstance(sld, list):
            for entry in sld:
                if isinstance(entry, dict) and entry.get("href"):
                    found.append(
                        {
                            "title": node.get("title") or entry.get("value") or "",
                            "url": entry["href"],
                            "source_post": entry["href"],
                            "saved_context": (
                                f"Instagram saved export, timestamp {entry['timestamp']}"
                                if entry.get("timestamp")
                                else "Instagram saved export"
                            ),
                        }
                    )
        for value in node.values():
            walk_instagram(value, found)
    elif isinstance(node, list):
        for item in node:
            walk_instagram(item, found)


def parse_json(path, flat):
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    # This app's own export / references format
    if isinstance(data, dict) and isinstance(data.get("references"), list):
        return [
            normalise(
                {
                    **r,
                    "technique_ids": r.get("technique_ids")
                    or r.get("techniqueIds")
                    or [t.get("id") for t in r.get("techniques", []) if isinstance(t, dict)],
                },
                flat,
                "imported from references JSON",
            )
            for r in data["references"]
        ]
    # Plain array of objects with title/url-ish keys
    if isinstance(data, list) and data and all(isinstance(x, dict) for x in data):
        if any("string_list_data" not in x and (x.get("url") or x.get("href")) for x in data):
            return [
                normalise(
                    {
                        "title": x.get("title") or x.get("name") or "",
                        "url": x.get("url") or x.get("href") or "",
                        "notes": x.get("notes") or x.get("caption") or "",
                        "creator": x.get("creator") or x.get("username") or "",
                        "source_post": x.get("source_post") or "",
                        "technique_ids": x.get("technique_ids") or x.get("techniqueIds") or [],
                    },
                    flat,
                    "imported from JSON",
                )
                for x in data
            ]
    # Instagram export shapes (saved_saved_media etc.) — walk defensively
    found = []
    walk_instagram(data, found)
    return [normalise(r, flat, "Instagram saved export") for r in found]


CSV_FIELDS = {
    "title": ["title", "name", "resource_name"],
    "url": ["url", "resource_url", "href", "link"],
    "notes": ["notes", "description", "caption"],
    "creator": ["creator", "creators_who_showed_it", "username", "creator_username"],
    "source_post": ["source_post", "source_posts", "source_post_url"],
    "provenance": ["provenance", "how_found"],
    "saved_context": ["saved_context", "category", "resource_type"],
}


def parse_csv(path, flat):
    refs = []
    with open(path, newline="", encoding="utf-8-sig") as fh:
        reader = csv.DictReader(fh)
        headers = {h.lower().strip(): h for h in (reader.fieldnames or [])}
        col = {}
        for field, candidates in CSV_FIELDS.items():
            for cand in candidates:
                if cand in headers:
                    col[field] = headers[cand]
                    break
        if "title" not in col and "url" not in col:
            raise SystemExit(
                f"CSV needs a title/name or url column; found: {sorted(headers)}"
            )
        for row in reader:
            raw = {field: (row.get(col[field]) or "") for field in col}
            # source_posts may hold several URLs; keep the first
            raw["source_post"] = raw.get("source_post", "").split(";")[0].strip()
            refs.append(normalise(raw, flat, "imported from CSV"))
    return refs


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("input", help="Instagram export JSON, references JSON, or CSV")
    parser.add_argument("-o", "--output", default="data/references.json",
                        help="output references JSON (default: data/references.json)")
    parser.add_argument("--append", action="store_true",
                        help="merge into the existing output file instead of replacing it")
    parser.add_argument("--taxonomy", default=None,
                        help="path to taxonomy.json (default: data/taxonomy.json next to the repo, or beside this script's parent)")
    parser.add_argument("--limit", type=int, default=4,
                        help="max suggested techniques per reference (default: 4)")
    args = parser.parse_args(argv)

    script_dir = Path(__file__).resolve().parent
    taxonomy_path = args.taxonomy or next(
        (p for p in [Path("data/taxonomy.json"), script_dir.parent / "data" / "taxonomy.json"] if p.exists()),
        "data/taxonomy.json",
    )
    flat = load_taxonomy(taxonomy_path)

    in_path = Path(args.input)
    if in_path.suffix.lower() == ".csv":
        refs = parse_csv(in_path, flat)
    else:
        refs = parse_json(in_path, flat)
    refs = [r for r in refs if r]
    # de-dupe by id, keep first
    seen, unique = set(), []
    for ref in refs:
        if ref["id"] not in seen:
            seen.add(ref["id"])
            unique.append(ref)
    refs = unique

    out_path = Path(args.output)
    existing = []
    if args.append and out_path.exists():
        try:
            existing = json.loads(out_path.read_text(encoding="utf-8")).get("references", [])
        except (ValueError, AttributeError):
            existing = []
        have = {r.get("id") for r in existing}
        refs = existing + [r for r in refs if r["id"] not in have]

    payload = {
        "title": "Classified references — saves by technique",
        "version": "0.2.0",
        "note": "References classified by technique id (see data/taxonomy.json). "
                "technique_ids from import are keyword suggestions — review them.",
        "references": refs,
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    tagged = sum(1 for r in refs if r["technique_ids"])
    print(f"{len(refs)} references -> {out_path} ({tagged} with technique tags)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
