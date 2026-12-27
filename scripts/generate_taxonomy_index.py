#!/usr/bin/env python3
"""Generate a static, accessible taxonomy index from canonical public data."""
import argparse
import html
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "data/taxonomy.json"
OUTPUT = ROOT / "taxonomy/index.html"


def e(value):
    return html.escape(str(value), quote=True)


def render(data):
    ops = data["operations"]
    domains = [domain for op in ops for domain in op["domains"]]
    moves = [move for domain in domains for move in domain["techniques"]]
    ids = [move["id"] for move in moves]
    all_ids = [item["id"] for item in ops + domains + moves]
    if len(all_ids) != len(set(all_ids)):
        raise ValueError("Duplicate intent, route or technique ID")
    known = set(ids)
    for op in ops:
        for seq in op["sequences"]:
            if set(seq["steps"]) - known:
                raise ValueError("Unknown sequence step in " + op["id"])
    for move in moves:
        links = [p["id"] for p in move["pairs_with"]] + move["sequence"]["before"] + move["sequence"]["after"]
        if set(links) - known:
            raise ValueError("Unknown technique reference in " + move["id"])
    header = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Visual Storytelling Taxonomy — Intent, routes and design techniques</title>
<meta name="description" content="A decision-first, machine-readable taxonomy of visual storytelling intent, decision routes and design techniques for designers and AI agents.">
<link rel="canonical" href="https://chriszyu.github.io/visual-taxonomy/taxonomy/">
<meta property="og:type" content="website">
<meta property="og:title" content="Visual Storytelling Taxonomy — Text index">
<meta property="og:description" content="Browse visual storytelling techniques by intent and decision route.">
<meta property="og:url" content="https://chriszyu.github.io/visual-taxonomy/taxonomy/">
<style>
:root{color-scheme:light dark;--bg:#f9f8f6;--ink:#202124;--muted:#52565d;--line:#d5d8dd;--accent:#285d79}
@media(prefers-color-scheme:dark){:root{--bg:#161819;--ink:#f0f1f2;--muted:#b7bcc1;--line:#45494e;--accent:#aadcf0}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:1rem/1.65 system-ui,sans-serif}main{max-width:56rem;margin:auto;padding:clamp(1rem,5vw,3rem)}h1{font-size:clamp(2rem,6vw,3.5rem);letter-spacing:-.045em;line-height:1.05;margin:1.5rem 0 1rem}h2{font-size:1.9rem;margin:2.5rem 0 .4rem;line-height:1.2}h3{font-size:1.3rem;margin:1.8rem 0 .4rem}h4{font-size:1.08rem;margin:.2rem 0 .4rem}a{color:var(--accent);text-underline-offset:.15em}a:focus-visible{outline:2px solid;padding:.1rem}nav ul{display:flex;flex-wrap:wrap;gap:.6rem 1.25rem;list-style:none;padding:0}p{margin:.4rem 0 .7rem}article{border-top:1px solid var(--line);padding:1rem 0}.muted{color:var(--muted)}code{overflow-wrap:anywhere}section,article{scroll-margin-top:1rem}footer{border-top:1px solid var(--line);padding-top:1rem;margin-top:2rem}
</style>
</head>
<body>
<main>
<a href="../">← Interactive graph</a>
<h1>Visual Storytelling Taxonomy</h1>"""
    out = [header, f'<p class="muted">Version {e(data["version"])} · {len(ops)} intents · {len(domains)} decision routes · {len(moves)} techniques</p>',
           '<p>A decision-first design reference for humans and AI agents. Start with the storytelling job, choose the relevant decision route, then select a technique based on its trigger and constraints.</p>',
           '<p><a href="../data/taxonomy.json">Canonical JSON</a> · <a href="../data/taxonomy.schema.json">JSON Schema</a> · <a href="https://github.com/chriszyu/visual-taxonomy#readme">Repository and usage guide</a></p>',
           '<nav aria-label="Storytelling intents"><ul>']
    for op in ops:
        out.append(f'<li><a href="#{e(op["id"])}">{e(op["name"])}</a></li>')
    out.append('</ul></nav>')
    for op in ops:
        out.extend([f'<section id="{e(op["id"])}"><h2>{e(op["name"])}</h2>', f'<p><strong>{e(op["question"])}</strong></p>', f'<p>{e(op["description"])}</p>', f'<p>{e(op["use_when_brief_needs"])}</p>'])
        for domain in op["domains"]:
            out.extend([f'<section id="{e(domain["id"])}"><h3>{e(domain["name"])}</h3>', f'<p>{e(domain["description"])}</p>', f'<p><strong>Choose when:</strong> {e(domain["choose_when"])}</p>'])
            for move in domain["techniques"]:
                out.extend([f'<article id="{e(move["id"])}"><h4>{e(move["name"])}</h4>',
                            f'<p>{e(move["definition"])}</p>',
                            f'<p><strong>Use when:</strong> {e(move["trigger"])}</p>',
                            f'<p><strong>Avoid when:</strong> {e(move["avoid_when"])}</p>',
                            f'<p class="muted">Intensity: {e(move["intensity"])} · Story beats: {e(", ".join(move["beats"]))} · ID: <code>{e(move["id"])}</code></p>',
                            '</article>'])
            out.append('</section>')
        out.append('</section>')
    out.extend(['<footer>Generated from the canonical public taxonomy. Cite technique IDs and version. Original taxonomy and implementation: <a href="https://www.chriszyu.com/">Chris Yu</a>. Referenced works retain their creators’ rights; adapt mechanisms rather than copying visuals.</footer>', '</main>', '</body>', '</html>'])
    return "\n".join(out) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Fail if the checked-in HTML is stale")
    args = parser.parse_args()
    data = json.loads(SOURCE.read_text(encoding="utf-8"))
    output = render(data)
    if args.check:
        if OUTPUT.read_text(encoding="utf-8") != output:
            raise SystemExit("Taxonomy index is stale; regenerate with python3 scripts/generate_taxonomy_index.py")
    else:
        OUTPUT.parent.mkdir(parents=True, exist_ok=True)
        OUTPUT.write_text(output, encoding="utf-8")
    print("Taxonomy index is current")


if __name__ == "__main__":
    main()
