/**
 * Dossier and 6D storytelling radar HTML builders for expanded graph nodes.
 */

import { STORY_AXES, domainFromUrl, opColor, safeHttpUrl } from "./data.js";
import { glyphSvg } from "./glyphs.js";
import { previewUrl } from "./previews.js";
import { familyName, lightBand, lightNames, saturationBand, saturationNames } from "./visual.js";

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );

export const INTENSITY_LABELS = {
  minimal: "Minimal / Calm",
  balanced: "Balanced",
  loud: "Loud / High-Contrast",
};

function isEligible(ctx, key) {
  return !ctx.eligibility || ctx.eligibility.isEligible(key);
}

function movePillHtml(ctx, id) {
  const f = ctx.index.techMap.get(id);
  if (!f) return "";
  if (ctx.eligibility?.restricted && !isEligible(ctx, `tech:${id}`)) {
    return `<span class="tag-pill muted">${esc(f.technique.name)}</span>`;
  }
  return `<button type="button" class="tag-pill is-op" style="--op-color:${opColor(f.operation.id)}" data-jump="tech:${id}">${esc(f.technique.name)}</button>`;
}

function categoryJumpPillHtml(ctx, key, label, color) {
  if (ctx.eligibility?.restricted && !isEligible(ctx, key)) {
    return `<span class="tag-pill muted">${esc(label)}</span>`;
  }
  return `<button type="button" class="tag-pill is-op" style="--op-color:${color}" data-jump="${esc(key)}">${esc(label)}</button>`;
}

export function buildRadarSvg(storyVec, color, compact = false) {
  const values = storyVec?.values || [0.2, 0.2, 0.2, 0.2, 0.2, 0.2];
  const domIdx = storyVec?.domIdx ?? -1;
  const cx = 72;
  const cy = 72;
  const R = 48;
  const pt = (idx, mag) => {
    const ang = -Math.PI / 2 + (idx * Math.PI * 2) / 6;
    return [cx + Math.cos(ang) * R * mag, cy + Math.sin(ang) * R * mag];
  };
  const ringPoly = (m) =>
    Array.from({ length: 6 }, (_, i) => pt(i, m).map((v) => v.toFixed(1)).join(",")).join(" ");
  const spokes = Array.from({ length: 6 }, (_, i) => {
    const [x, y] = pt(i, 1);
    return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--line-strong)" stroke-width="0.75" opacity="0.7"/>`;
  }).join("");
  const dataPts = values.map((val, i) => pt(i, val));
  const dataPoly = dataPts.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ");
  const dots = dataPts
    .map(([x, y], i) => {
      const axis = STORY_AXES[i];
      const r = i === domIdx ? 3.2 : 2.1;
      const fill = i === domIdx ? color : "var(--ink)";
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${fill}"><title>${esc(axis.label)}: ${values[i].toFixed(2)}</title></circle>`;
    })
    .join("");
  const labels = STORY_AXES.map((axis, i) => {
    const [x, y] = pt(i, 1.24);
    const fill = i === domIdx ? color : "var(--ink-muted)";
    return `<text x="${x.toFixed(1)}" y="${(y + 3).toFixed(1)}" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="8.5" font-weight="${i === domIdx ? 600 : 500}" fill="${fill}">${axis.code}</text>`;
  }).join("");
  return `<svg class="radar-svg" viewBox="${compact ? "16 16 112 112" : "0 0 144 144"}" role="img" aria-label="6D storytelling profile radar chart">
    <polygon points="${ringPoly(0.33)}" fill="none" stroke="var(--line)" stroke-width="0.75"/>
    <polygon points="${ringPoly(0.66)}" fill="none" stroke="var(--line)" stroke-width="0.75"/>
    <polygon points="${ringPoly(1.0)}" fill="none" stroke="var(--line-strong)" stroke-width="0.85"/>
    ${spokes}
    <polygon points="${dataPoly}" fill="color-mix(in srgb, ${color} 20%, transparent)" stroke="${color}" stroke-width="1.5"/>
    ${dots}
    ${compact ? "" : labels}
  </svg>`;
}

function buildStoryProfileHtml(storyVec, color) {
  if (!storyVec?.values) return "";
  const domIdx = storyVec.domIdx ?? -1;
  const rows = storyVec.values
    .map((val, i) => {
      const axis = STORY_AXES[i];
      const axisColor = opColor(axis.id);
      return `
        <div class="fb-row${i === domIdx ? " is-dom" : ""}" style="--axis-color:${axisColor}">
          <span class="fb-sym">${axis.code}</span>
          <span class="fb-name">${esc(axis.label)}</span>
          <span class="fb-track"><i style="width:${Math.round(val * 100)}%"></i></span>
          <span class="fb-val">${val.toFixed(2)}</span>
        </div>`;
    })
    .join("");
  return `
    <div class="inspect-section story-profile-section">
      <h3>Storytelling profile (6D)</h3>
      <div class="full-vec-grid">
        ${buildRadarSvg(storyVec, color)}
        <div class="full-basis-rows">${rows}</div>
      </div>
    </div>`;
}

function buildDossierParts(node, ctx) {
  const color = opColor(node.opId);
  const { index, saves, profiles, unavailable, eligibility } = ctx;
  const profileHtml = buildStoryProfileHtml(node.storyVec, color);

  if (node.kind === "operation") {
    const op = node.data;
    const routesHtml = op.domains
      .map(
        (d) => `
      <div class="route-card">
        <div class="route-card-head">
          ${categoryJumpPillHtml(ctx, `dom:${op.id}::${d.id}`, d.name, color)}
          <span class="mono-tag">${d.techniques.length} MOVES</span>
        </div>
        <p>${esc(d.choose_when || d.description)}</p>
      </div>`
      )
      .join("");
    const seqHtml = (op.sequences || [])
      .map(
        (seq) => `
      <div class="seq-card">
        <div class="seq-title">${esc(seq.name)} <span class="muted">— ${esc(seq.when)}</span></div>
        <div class="seq-chain">${seq.steps.map((id) => movePillHtml(ctx, id)).filter(Boolean).join('<span class="seq-arrow">→</span>')}</div>
      </div>`
      )
      .join("");
    const beatsHtml = (op.story_beats || []).map((b) => `<span class="tag-pill">${esc(b)}</span>`).join("");
    const intensityLabel = INTENSITY_LABELS[op.intensity] || op.intensity || "";
    return {
      eyebrow: `${glyphSvg("operation", op.id)} 01 Storytelling Intent${intensityLabel ? ` · ${esc(intensityLabel)}` : ""}`,
      title: op.name,
      sub: op.question,
      left: `
        <div class="inspect-section"><h3>When to reach for ${esc(op.name)}</h3><p>${esc(op.use_when_brief_needs || op.description)}</p></div>
        <div class="inspect-section"><h3>Core mechanism</h3><p>${esc(op.description)}</p></div>
        ${profileHtml}
        ${beatsHtml ? `<div class="inspect-section"><h3>Typical story beats</h3><div class="inspect-tags">${beatsHtml}</div></div>` : ""}`,
      right: `
        <div class="inspect-section"><h3>Decision fork (02 Routes)</h3><div class="route-list">${routesHtml}</div></div>
        ${seqHtml ? `<div class="inspect-section"><h3>Frequent storytelling sequences</h3><div class="seq-list">${seqHtml}</div></div>` : ""}`,
      foot: `${index.taxonomy.operations.length} Intents · ${index.domMap.size} Routes · ${index.flat.length} Moves`,
      color,
    };
  }

  if (node.kind === "domain") {
    const { operation: op, domain: dom } = node.data;
    const sibling = op.domains.find((d) => d.id !== dom.id);
    const movesHtml = dom.techniques
      .map(
        (t) => `
      <div class="route-card">
        <div class="route-card-head">
          ${categoryJumpPillHtml(ctx, `tech:${t.id}`, t.name, color)}
          <span class="mono-tag">${esc(INTENSITY_LABELS[t.intensity] || t.intensity || "")}</span>
        </div>
        <p>${esc(t.trigger || t.definition)}</p>
      </div>`
      )
      .join("");
    return {
      eyebrow: `${glyphSvg("domain", dom.id)} ${esc(op.name)} → 02 Decision Route`,
      title: dom.name,
      sub: `Intent: ${op.name}`,
      left: `
        <div class="inspect-section"><h3>Choose this route when</h3><p>${esc(dom.choose_when || dom.description)}</p></div>
        ${profileHtml}
        <div class="inspect-section"><h3>Overview</h3><p>${esc(dom.description)}</p></div>
        ${sibling ? `<div class="inspect-section"><h3>Alternative route under ${esc(op.name)}</h3><p>${categoryJumpPillHtml(ctx, `dom:${op.id}::${sibling.id}`, sibling.name, color)} — ${esc(sibling.choose_when || sibling.description)}</p></div>` : ""}`,
      right: `<div class="inspect-section"><h3>Moves on this route (${dom.techniques.length})</h3><div class="route-list">${movesHtml}</div></div>`,
      foot: `Click any move to inspect triggers, pairings, and sequences`,
      color,
    };
  }

  if (node.kind === "technique") {
    const { operation: op, domain: dom, technique: t } = node.data;
    const linked = saves.filter((r) => r.technique_ids.includes(t.id));
    const eligibleLinked = eligibility?.restricted
      ? linked.filter((r) => isEligible(ctx, `save:${r.id}`))
      : linked;
    const hiddenCount = linked.length - eligibleLinked.length;
    const intensityLabel = INTENSITY_LABELS[t.intensity] || t.intensity || "";
    const pairsHtml = (t.pairs_with || [])
      .map((pair) => {
        const pill = movePillHtml(ctx, pair.id);
        return pill ? `<div class="pair-row">${pill}<span>${esc(pair.why)}</span></div>` : "";
      })
      .filter(Boolean)
      .join("");
    const seq = t.sequence;
    const seqHtml = seq
      ? `
      <div class="seq-card">
        <div class="seq-chain">
          ${(seq.before || []).map((id) => movePillHtml(ctx, id)).filter(Boolean).join('<span class="seq-arrow">/</span>')}
          <span class="seq-arrow">→</span>
          <span class="tag-pill is-op is-current" style="--op-color:${color}">${esc(t.name)}</span>
          <span class="seq-arrow">→</span>
          ${(seq.after || []).map((id) => movePillHtml(ctx, id)).filter(Boolean).join('<span class="seq-arrow">/</span>')}
        </div>
        <p class="seq-note">${esc(seq.note)}</p>
      </div>`
      : "";

    return {
      eyebrow: `${glyphSvg("technique", t.id)} ${esc(op.name)} → ${esc(dom.name)}`,
      title: t.name,
      sub: `03 Move · ${intensityLabel}${t.beats?.length ? ` · Beats: ${t.beats.join(", ")}` : ""} · ${linked.length} linked save${linked.length === 1 ? "" : "s"}`,
      left: `
        <div class="inspect-section"><h3>What it is</h3><p>${esc(t.definition)}</p></div>
        <div class="inspect-section"><h3>Trigger — use when</h3><p>${esc(t.trigger || t.use_when)}</p></div>
        <div class="inspect-section"><h3>Avoid when (and use instead)</h3><p>${esc(t.avoid_when || t.watch_out)}</p></div>
        <div class="inspect-section"><h3>Try it — brief to visual</h3><p class="inspect-prompt" style="--op-color:${color}">${esc(t.example_prompt)}</p></div>`,
      right: `
        <div class="inspect-section"><h3>What it communicates</h3><p>${esc(t.communicates)}</p></div>
        ${profileHtml}
        ${pairsHtml ? `<div class="inspect-section"><h3>Complementary pairings</h3><div class="pair-list">${pairsHtml}</div></div>` : ""}
        ${seqHtml ? `<div class="inspect-section"><h3>Typical storytelling sequence</h3>${seqHtml}</div>` : ""}
        <div class="inspect-section">
          <h3>Story beats &amp; moods</h3>
          <div class="inspect-tags">
            ${intensityLabel ? `<span class="tag-pill is-op" style="--op-color:${color}">${esc(intensityLabel)}</span>` : ""}
            ${(t.beats || []).map((b) => `<span class="tag-pill">${esc(b)}</span>`).join("")}
            ${(t.moods || []).map((m) => `<span class="tag-pill">${esc(m)}</span>`).join("")}
          </div>
        </div>
        <div class="inspect-section">
          <h3>Linked saves (${eligibleLinked.length}${hiddenCount ? ` of ${linked.length}` : ""})</h3>
          ${(() => {
            if (!eligibleLinked.length) {
              return `<p class="muted">${hiddenCount ? "No eligible saves match the active filter." : "No saves mapped to this move yet."}</p>`;
            }
            const hasPreview = (r) => {
              const u = previewUrl(r);
              return Boolean(u && !unavailable.has(u));
            };
            const ordered = [...eligibleLinked].sort((a, b) => Number(hasPreview(b)) - Number(hasPreview(a)));
            const shown = ordered.slice(0, 24);
            const extra = eligibleLinked.length - shown.length;
            return `<div class="inspect-tags">${shown.map((r) => `<button type="button" class="tag-pill" data-jump="save:${esc(r.id)}">${esc(r.title)}</button>`).join("")}${extra > 0 ? `<span class="tag-pill muted">+${extra} more · use Orbit or Search</span>` : ""}${hiddenCount > 0 ? `<span class="tag-pill muted">${hiddenCount} hidden by filter</span>` : ""}</div>`;
          })()}
        </div>
        <div class="inspect-links">
          <button type="button" class="rail-btn is-accent" data-orbit="tech:${esc(t.id)}">Orbit connections</button>
        </div>`,
      foot: `01 ${op.name} → 02 ${dom.name} → 03 ${t.name}`,
      color,
    };
  }

  const ref = node.data;
  const safeUrl = safeHttpUrl(ref.url, false);
  const safeSource = safeHttpUrl(ref.source_post, false);
  const rawSmall = previewUrl(ref, "small");
  const rawLarge = previewUrl(ref, "large");
  const safeSmall = rawSmall && !unavailable.has(rawSmall) ? rawSmall : "";
  const safeLarge = rawLarge && !unavailable.has(rawLarge) ? rawLarge : "";
  const dom = domainFromUrl(safeUrl || safeSource);
  const hasMoves = ref.technique_ids.length > 0;
  const techs = hasMoves
    ? ref.technique_ids.map((id) => movePillHtml(ctx, id)).join("")
    : `<span class="tag-pill muted">Unclassified</span>`;
  const suggestedHtml = ref.suggested_technique_ids?.length
    ? `<div class="inspect-section">
        <h3>Suggested moves (unconfirmed)</h3>
        <div class="inspect-tags">${ref.suggested_technique_ids.map((id) => movePillHtml(ctx, id)).join("")}</div>
        ${ref.matched_keywords?.length ? `<p class="rail-note">Matched keywords: ${esc(ref.matched_keywords.join(", "))}</p>` : ""}
      </div>`
    : "";
  const profile = profiles.get(ref.id);
  const shadows = profile && Math.round(100 * (profile.tones[0] + profile.tones[1]));
  const highlights = profile && 100 - Math.round(100 * (profile.tones[0] + profile.tones[1] + profile.tones[2]));
  const toneSummary = profile ? `
    <div class="inspect-section">
      <h3>Color &amp; lightness</h3>
      <p>${familyName(profile)} · ${lightNames[lightBand(profile.light)]} · ${saturationNames[saturationBand(profile.saturation)]}</p>
      <div class="tone-strip" aria-label="Distribution of thumbnail brightness">
        ${profile.tones.map((fraction, i) => `<span style="flex:${fraction}" title="${lightNames[i]} · ${Math.round(fraction * 100)}%"></span>`).join("")}
      </div>
      <p class="muted">Shadows ${shadows}% · Midtones ${100 - shadows - highlights}% · Highlights ${highlights}%</p>
    </div>` : "";
  const qual = eligibility?.getSaveQualification(ref) || null;
  const qualHtml =
    qual?.restricted && qual.eligible && qual.matchedMoves.length
      ? `<div class="inspect-section">
          <h3>${qual.viaSecondary ? "Qualifies via secondary move" : "Matches active brief"}</h3>
          <p>${qual.matchedMoves
            .map((m) => `${esc(m.opName)} → ${esc(m.name)}${m.reasons.length ? ` (${esc(m.reasons.join(", "))})` : ""}`)
            .join(" · ")}${qual.primaryGroupDim && qual.primaryOpName ? ` <span class="muted">— primary heading ${esc(qual.primaryOpName)} is outside this brief</span>` : ""}</p>
        </div>`
      : "";
  const qualSub =
    qual?.viaSecondary && qual.matchedMoves.length
      ? `via ${qual.matchedMoves.map((m) => m.name).join(", ")}`
      : "";
  const placeholderHtml = `<div class="node-full-placeholder" style="--op-color:${color}">${glyphSvg("technique", ref.technique_ids[0] || "", "glyph glyph-lg")}<span class="mono-tag">${esc(dom || ref.medium || "reference")}</span></div>`;
  let media = placeholderHtml;
  if (safeLarge && safeSmall && safeLarge !== safeSmall) {
    media = `<div class="node-full-stage-media">
      <img class="node-full-media node-full-media-small" src="${esc(safeSmall)}" alt="" aria-hidden="true" decoding="async">
      <img class="node-full-media node-full-media-large" src="${esc(safeLarge)}" alt="${esc(ref.title)}" decoding="async">
      ${placeholderHtml}
    </div>`;
  } else if (safeLarge || safeSmall) {
    const src = safeLarge || safeSmall;
    media = `<div class="node-full-stage-media">
      <img class="node-full-media node-full-media-large" src="${esc(src)}" alt="${esc(ref.title)}" decoding="async">
      ${placeholderHtml}
    </div>`;
  }

  return {
    eyebrow: `04 Execution · ${esc(ref.origin === "seed" ? "Curated" : ref.origin === "archive" ? (hasMoves ? "Archive" : "Archive (unclassified)") : "Local")}`,
    title: ref.title,
    sub: [ref.creator, dom, ref.medium, qualSub].filter(Boolean).join(" · "),
    media,
    details: `
      ${hasMoves ? profileHtml : ""}
      ${qualHtml}
      ${toneSummary}
      ${ref.what_it_is ? `<div class="inspect-section"><h3>What it is</h3><p>${esc(ref.what_it_is)}</p></div>` : ""}
      ${ref.why_it_works ? `<div class="inspect-section"><h3>Why it works</h3><p>${esc(ref.why_it_works)}</p></div>` : ""}
      ${ref.when_to_use ? `<div class="inspect-section"><h3>When to reference / avoid</h3><p>${esc(ref.when_to_use)}</p></div>` : ""}
      <div class="inspect-section">
        <h3>Storytelling moves</h3>
        <div class="inspect-tags">${techs}</div>
        ${hasMoves && ref.auto_tagged && ref.matched_keywords.length ? `<p class="rail-note">Matched keywords: ${esc(ref.matched_keywords.join(", "))}</p>` : ""}
      </div>
      ${suggestedHtml}
      ${ref.tags?.length ? `<div class="inspect-section"><h3>Tags</h3><div class="inspect-tags">${ref.tags.map((t) => `<span class="tag-pill">${esc(t)}</span>`).join("")}</div></div>` : ""}
      ${ref.entry_path ? `<div class="inspect-section"><h3>Repository entry</h3><p><code>${esc(ref.entry_path)}</code></p></div>` : ""}
      <div class="inspect-links">
        ${safeUrl ? `<a class="rail-btn is-accent" href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer">Open resource ↗</a>` : ""}
        ${safeSource && safeSource !== safeUrl ? `<a class="rail-btn" href="${esc(safeSource)}" target="_blank" rel="noopener noreferrer">Source post ↗</a>` : ""}
        <button type="button" class="rail-btn" data-orbit="save:${esc(ref.id)}">Orbit</button>
        ${ref.origin === "local" ? `<button type="button" class="rail-btn is-danger" data-delete="${esc(ref.id)}">Delete local save</button>` : ""}
      </div>`,
    foot: ref.entry_path || ref.saved_context || "Visual Taxonomy Reference",
    color,
  };
}

export function buildFullHtml(node, ctx) {
  const p = buildDossierParts(node, ctx);
  if (node.kind === "save") {
    return `
      <div class="node-full-save-layout" style="--op-color:${p.color}">
        <div class="node-full-stage">
          ${p.media}
          <aside class="node-full-details node-full-scroll" aria-label="Reference details">
            <div class="node-full-details-head">
              <div class="inspect-eyebrow" style="--op-color:${p.color}">${p.eyebrow}</div>
              <p class="inspect-creator">${esc(p.foot)}</p>
            </div>
            ${p.details}
          </aside>
        </div>
        <div class="node-full-caption">
          <div class="node-full-caption-copy">
            <h2 class="node-full-caption-title">${esc(p.title)}</h2>
            ${p.sub ? `<p class="node-full-caption-sub">${esc(p.sub)}</p>` : ""}
          </div>
          <div class="node-full-caption-actions">
            <button type="button" class="node-full-exit" data-exit-full>← Field [Esc]</button>
          </div>
        </div>
      </div>`;
  }
  return `
    <div class="node-full-head" style="--op-color:${p.color}">
      <div>
        <div class="inspect-eyebrow" style="--op-color:${p.color}">${p.eyebrow}</div>
        <h2 class="inspect-title">${esc(p.title)}</h2>
        ${p.sub ? `<p class="inspect-creator">${esc(p.sub)}</p>` : ""}
      </div>
      <button type="button" class="node-full-exit" data-exit-full>← FIELD [ESC]</button>
    </div>
    <div class="node-full-scroll">
      <div class="node-full-grid">
        <div>${p.left}</div>
        <div>${p.right}</div>
      </div>
    </div>
    <div class="node-full-foot">
      <span>${esc(p.foot)}</span>
      <span>SCROLL OUT OR PRESS ESC TO RETURN</span>
    </div>`;
}
