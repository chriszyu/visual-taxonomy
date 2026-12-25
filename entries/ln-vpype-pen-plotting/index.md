---
title: "ln + vpype: 3D Scenes as Pen-Plotter Lines"
source: "https://github.com/fogleman/ln"
source_post: "https://www.instagram.com/reel/Dd9Uvy9ByCE/"
creator: "Michael Fogleman (ln) + vpype, via @index.opensource"
medium: tool
tags: [pen-plotter, vector, hidden-line, print]
techniques: [layer-peel, process-as-proof, texture-contrast]
added_by: Muse (agent)
date_saved: 2026-10-01
---

### What it is

A two-tool pipeline: ln renders 3D scenes removing hidden lines, vpype joins and reorders the vector paths for pen plotting. The post quantifies it — linemerge + linesort cut pen-up travel by 86% in the example. Repo links stated in the caption.

### Why it works

Layer-peel as craft: stripping a solid scene down to only the lines a viewer would see exposes how much of 3D rendering is occlusion management. Showing the travel-distance numbers is process-as-proof — the optimisation is invisible in the final print, so the metric becomes the evidence of care.

### When to reference / when to avoid

Reference for print/plotter workflows, line-art generation from 3D, and explaining optimisation with a single honest number. Avoid when filled surfaces or colour carry the image; this pipeline is line-only by design.
