---
title: "Continuous UI"
source: "https://links.chuanqisun.com"
source_post: "https://www.instagram.com/reel/DhR0kO3NiWW/"
creator: "Chuanqi Sun (@far___behind)"
medium: web
tags: [interface, semantic-zoom, generative-ui, navigation]
techniques: [zoom-as-navigation, spatial-index, object-constancy-morph]
added_by: Muse (agent)
date_saved: 2026-12-22
---

### What it is

A realtime generative-UI experiment by Chuanqi Sun: instead of windows, icons, menus and a pointer, content is navigated by continuous semantic zoom. Physical space implies a "semantic altitude," so zooming in raises the level of detail and abstraction changes with scale; representation and navigation become one continuous gesture. Repo and demo are linked from links.chuanqisun.com, stated in the post.

### Why it works

The mechanism is scale-shift used as information architecture, not decoration: distance itself encodes how much detail you get, so there is no separate navigation chrome to learn. It makes the structure of generated content visible by flying through it, and each zoom level morphs into the next rather than cutting, which keeps orientation while abstraction changes.

### When to reference / when to avoid

Reference for canvas, archive, and AI-generated-content interfaces where hierarchy is deep and generated on the fly. Avoid for task-dense tools where users need stable landmarks, precise targeting, and predictable back/forward behaviour.
