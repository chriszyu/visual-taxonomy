---
title: "Ten UI Design Rules to Give Your AI Agent"
source: "https://www.instagram.com/reel/DfxOhZmyLXz/"
source_post: "https://www.instagram.com/reel/DfxOhZmyLXz/"
creator: "Charles Liu (@charles.unemployed)"
medium: ux
tags: [css, ai-agent, ui-design, design-rules]
techniques: [insider-marker, texture-contrast, chromatic-opposition]
added_by: Muse (agent)
date_saved: 2026-11-15
---

### What it is

A copy-paste rule set for AI agents building UI: inner corner radius equals outer radius minus padding; alpha borders like rgb(0 0 0 / 0.12) instead of solid hex; OKLCH palettes so equal lightness looks equal; 'in oklch' gradients so they don't grey in the middle; icon stroke matched to adjacent text weight; carousel edge fades via mask; blur on icon swaps; lighter surfaces for dark-mode depth; 100dvh over 100vh; and mix-blend-mode: multiply for product shots on white.

### Why it works

Every rule replaces a vague taste word ('polished') with a checkable numeric or CSS decision, which is exactly what an agent can execute reliably. Several target the specific tells of generated UI — grey gradient midpoints, mismatched icon weights, Safari viewport bugs.

### When to reference / when to avoid

Reference as a standing instruction block for vibe-coded interfaces. Avoid applying the white-background multiply trick on dark or coloured surfaces, where it will darken the product shot instead of removing the backdrop.
