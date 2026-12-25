---
title: "Realtime LLM Vector Steering"
source: "https://tinyurl.com/spaceship-repo"
source_post: "https://www.instagram.com/reel/DfyQPhFtW-z/"
creator: "Chuanqi Sun (@far___behind)"
medium: web
tags: [llm, interaction, attention, realtime]
techniques: [data-made-visible, layer-peel, cause-and-effect-chain]
added_by: Muse (agent)
date_saved: 2026-11-15
---

### What it is

An interaction experiment for a near future where LLM and decision models run at 60 FPS: a focus monitor visualising what the model attends to, attention lock to bias it toward phrases, and future vector steering that decomposes a task into eigenvectors you can tune and re-compose. Repo link stated in the post.

### Why it works

It treats the model's internals as a control surface rather than a black box: attention becomes visible (data-made-visible), then manipulable, so cause-and-effect between a slider and the generated text is felt in realtime. Same author as Continuous UI — the through-line is making abstraction navigable by hand.

### When to reference / when to avoid

Reference for AI tool interfaces, steering/control UX, and explainability that invites play. Avoid presenting attention visualisations as faithful explanations; they are handles, not proof.
