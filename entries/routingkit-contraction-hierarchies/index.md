---
title: "RoutingKit — Contraction Hierarchies Visualised"
source: "https://github.com/RoutingKit/RoutingKit"
source_post: "https://www.instagram.com/reel/DeN8186O-ae/"
creator: "RoutingKit, via @index.opensource"
medium: data-visualization
tags: [routing, graph, algorithm, explainer]
techniques: [spatial-index, zoom-as-navigation, visual-metaphor]
added_by: Muse (agent)
date_saved: 2026-10-07
---

### What it is

RoutingKit finds lowest-travel-time routes on a road graph using Contraction Hierarchies: in the Seoul Station to Gangnam demonstration it settled 148 nodes total where Dijkstra settled 40,871, returning the same route. The explainer renders node rank as a 3D mountain. Repo link stated in the caption.

### Why it works

Turning rank into height is analogy-diagram at its best: an invisible preprocessing step becomes terrain, and the 148-vs-40,871 contrast makes algorithmic efficiency felt rather than asserted. The drawing, colours, and camera are admitted explainer craft, not the library itself.

### When to reference / when to avoid

Reference for algorithm explainers and performance storytelling with one honest comparison number. Avoid implying the visualisation is the product; separate explainer from tool.
