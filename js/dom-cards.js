/**
 * Promoted DOM card creation, full-content hydration, and LRU DOM syncing
 * extracted from GraphEngine.
 */

import { STORY_AXES, domainFromUrl, opColor } from "./data.js";
import { esc } from "./dossier.js";
import { glyphSvg } from "./glyphs.js";
import { previewUrl } from "./previews.js";

function basisPanelHtml(storyVec) {
  if (!storyVec || !Array.isArray(storyVec.values)) return "";
  const domAxis = STORY_AXES[storyVec.domIdx] || STORY_AXES[0];
  const domVal = storyVec.values[storyVec.domIdx] ?? 0;
  const cols = storyVec.values
    .map((val, idx) => {
      const axis = STORY_AXES[idx];
      const isDom = idx === storyVec.domIdx;
      return `
        <div class="b-col${isDom ? " is-dom" : ""}">
          <div class="b-track"><i style="width:${Math.round(val * 100)}%"></i></div>
          <div class="b-lbl"><span>${axis.code}</span><span>${val.toFixed(1)}</span></div>
        </div>`;
    })
    .join("");
  return `
    <div class="basis-panel">
      <div class="basis-head">
        <span>6D STORY PROFILE</span>
        <span>${domAxis.code} ${domVal.toFixed(2)}</span>
      </div>
      <div class="basis-bars">${cols}</div>
    </div>`;
}

export function ensureDomCard(engine, n) {
  let card = engine.domCards.get(n.key);
  if (card) return card;

  const el = document.createElement("article");
  el.className = `graph-node node-${n.kind}${n.micro ? " is-micro" : ""}`;
  el.dataset.key = n.key;
  el.style.setProperty("--op-color", opColor(n.opId));
  el.setAttribute("aria-label", `${n.kind}: ${n.label}`);

  let bodyHtml = "";
  const basisHtml = n.kind === "save" ? "" : basisPanelHtml(n.storyVec);
  if (n.kind === "operation") {
    bodyHtml = `
      <div class="node-inner op-inner">
        <div class="op-head">
          <span class="node-glyph">${glyphSvg("operation", n.id)}</span>
          <span class="node-label">${esc(n.label)}</span>
        </div>
        <div class="op-detail">
          <p class="node-mid-copy">${esc(n.data.question)}</p>
          ${basisHtml}
        </div>
      </div>`;
  } else if (n.kind === "domain") {
    bodyHtml = `
      <div class="node-inner dom-inner">
        <div class="dom-head">
          <span class="node-glyph">${glyphSvg("domain", n.domId)}</span>
          <span class="node-label">${esc(n.label)}</span>
        </div>
        <div class="dom-detail">
          <p class="node-mid-copy">${esc(n.data.domain.choose_when || n.data.domain.description)}</p>
          ${basisHtml}
        </div>
      </div>`;
  } else if (n.kind === "technique") {
    const count = engine.saveCounts.get(n.id) || 0;
    bodyHtml = `
      <div class="node-inner tech-inner">
        <div class="tech-head">
          <span class="node-glyph">${glyphSvg("technique", n.id)}</span>
          <span class="node-label">${esc(n.label)}</span>
          <span class="node-badge" ${count ? "" : "hidden"}>${count || ""}</span>
        </div>
        <div class="tech-detail">
          <p class="tech-path">${esc(n.data.operation.name)} · ${esc(n.data.domain.name)}</p>
          <p class="tech-comm">${esc(n.data.technique.communicates)}</p>
        </div>
        ${basisHtml}
        <div class="tech-deep">
          <p class="tech-def">${esc(n.data.technique.definition)}</p>
        </div>
      </div>`;
  } else {
    const ref = n.data;
    const dom = domainFromUrl(ref.url || ref.source_post);
    const primaryTechId = ref.technique_ids[0] || "";
    const rawUrl = previewUrl(ref, "small");
    const url = rawUrl && !engine.cb.isPreviewUnavailable?.(rawUrl) ? rawUrl : "";
    const thumbHtml = `${url ? `<img class="save-thumb" src="${esc(url)}" alt="${esc(ref.title)}" decoding="async">` : ""}
         <div class="save-fallback">
           <span class="save-fallback-glyph">${glyphSvg("technique", primaryTechId, "glyph glyph-lg")}</span>
           <span class="save-fallback-domain">${esc(dom || ref.medium || "reference")}</span>
         </div>`;
    bodyHtml = `
      <div class="node-inner save-inner">
        <div class="save-media">${thumbHtml}</div>
        <div class="save-meta">
          <div class="save-credit">
            <span class="save-title">${esc(ref.title)}</span>
            <span class="save-sub">${esc(ref.creator || dom || ref.medium)}</span>
          </div>
          ${engine.cb.buildPreviewRadar?.(n) || ""}
        </div>
      </div>`;
  }

  el.innerHTML = `<span class="att-bar" aria-hidden="true"></span>${bodyHtml}<div class="node-full" hidden></div>`;
  engine.nodeLayer.appendChild(el);

  card = {
    key: n.key,
    node: n,
    el,
    fullEl: el.querySelector(".node-full"),
    fullBuiltFor: "",
    vis: true,
    geo: "",
    w: -1,
    h: -1,
    op: "",
    z: "",
    att: "",
    clsMask: 0,
  };
  if (n.kind === "save") {
    card.thumb = el.querySelector(".save-thumb");
    if (card.thumb) {
      card.thumb.onload = () => {
        card.thumb.classList.add("is-loaded");
        engine.dirtyLens = true;
        engine.scheduleFrame?.();
      };
      if (card.thumb.complete && card.thumb.naturalWidth) card.thumb.onload();
    }
  }
  engine.domCards.set(n.key, card);
  return card;
}

export function ensureFullContent(engine, card) {
  const token = `${engine.saveCounts.size}:${engine.nodes.length}:${engine.filterVersion || 0}`;
  if (card.fullBuiltFor === token || !engine.cb.buildFullHtml) return;
  card.fullEl.innerHTML = engine.cb.buildFullHtml(card.node);
  card.fullBuiltFor = token;
  const smallImg = card.fullEl.querySelector?.(".node-full-media-small");
  if (smallImg) {
    smallImg.onload = () => smallImg.classList.add("is-loaded");
    if (smallImg.complete && smallImg.naturalWidth) smallImg.onload();
  }
  const largeImg = card.fullEl.querySelector?.(".node-full-media-large");
  if (largeImg && typeof largeImg.addEventListener === "function") {
    const markLoaded = () => largeImg.classList.add("is-loaded");
    if (largeImg.complete && largeImg.naturalWidth > 0) {
      markLoaded();
    } else {
      largeImg.addEventListener(
        "load",
        () => {
          if (typeof largeImg.decode === "function") largeImg.decode().then(markLoaded, markLoaded);
          else markLoaded();
        },
        { once: true }
      );
    }
  }
}

export function syncDomCards(engine, promoted, effKey, preview, hasFocus, hasFilter, bgNodeOpacity, domCacheLimit) {
  for (const [key, card] of engine.domCards.entries()) {
    if (!promoted.has(key)) {
      if (card.vis) {
        card.el.style.display = "none";
        card.vis = false;
      }
      if (card.clsMask & 39) {
        card.el.classList.remove("is-active", "is-pinned", "is-hovered", "is-fullscreen-panel");
        card.fullEl.hidden = true;
        card.clsMask &= ~39;
      }
    }
  }

  for (const key of promoted) {
    const n = engine.nodeMap.get(key);
    if (!n) continue;
    const card = engine.ensureDomCard(n);
    // Touch LRU order
    engine.domCards.delete(key);
    engine.domCards.set(key, card);

    const { el } = card;
    const isImm = key === engine.immersionKey;
    const w = Math.max(1, Math.round(n.curW));
    const h = Math.max(1, Math.round(n.curH));
    const x = Math.round(n.sx - w * 0.5);
    const y = Math.round(n.sy - h * 0.5);

    if (!card.vis) {
      el.style.display = "block";
      card.vis = true;
    }

    const geo = `${x},${y}`;
    if (card.geo !== geo) {
      el.style.transform = `translate3d(${x}px,${y}px,0)`;
      card.geo = geo;
    }
    if (card.w !== w) {
      el.style.width = `${w}px`;
      card.w = w;
    }
    if (card.h !== h) {
      el.style.height = `${h}px`;
      card.h = h;
    }

    const isMatch = !hasFilter || engine.filterSet.has(key);
    const isActive = (hasFocus || engine.highlightOverlay?.hasFocus) && isMatch && engine.activeNodes.has(key);
    const isPinned = isMatch && key === engine.pinnedKey;
    const isHovered = isMatch && key === effKey && key === engine.hoveredKey;
    const isDimmed = hasFilter && !isMatch;
    const isFull = isImm && engine.isDetailLocked() && isMatch && engine.fullBlend > 0.35;
    // Start with the thumbnail during a sweep. Upgrade only after hover settles.
    const settledPreview = isPinned || (n === preview && n.att > 0.98);
    const largeCard = (isImm || isPinned) && w >= 210;
    if (card.thumb && !isFull && !card.previewRequested && (settledPreview || largeCard)) {
      card.previewRequested = true;
      const thumb = card.thumb;
      const large = previewUrl(n.data, "large");
      if (large && thumb.getAttribute("src") !== large && !engine.cb.isPreviewUnavailable?.(large)) {
        // Keep the thumbnail visible if the higher-resolution file is slow or absent.
        const preload = new Image();
        preload.onload = () => {
          thumb.src = large;
          engine.dirtyLens = true;
          engine.scheduleFrame?.();
        };
        preload.src = large;
      }
    }
    el.inert = isDimmed;
    el.style.pointerEvents = isDimmed ? "none" : "";
    if (isDimmed) {
      el.tabIndex = -1;
      el.setAttribute("aria-hidden", "true");
    } else {
      el.removeAttribute("aria-hidden");
    }

    const opStr = isImm ? "1" : (n.alpha * bgNodeOpacity * (isDimmed ? 0.15 : engine.highlightOverlay?.categoryKey && !isActive ? 0.35 : 1)).toFixed(2);
    if (card.op !== opStr) {
      el.style.opacity = opStr;
      card.op = opStr;
    }

    const zStr = isImm ? "105" : isPinned ? "60" : isHovered ? "50" : isActive ? "30" : "18";
    if (card.z !== zStr) {
      el.style.zIndex = zStr;
      card.z = zStr;
    }

    const attStr = n.att.toFixed(2);
    if (card.att !== attStr) {
      el.style.setProperty("--att", attStr);
      card.att = attStr;
    }

    const mask =
      (isActive ? 1 : 0) |
      (isPinned ? 2 : 0) |
      (isHovered ? 4 : 0) |
      (hasFilter && isMatch ? 8 : 0) |
      (isDimmed ? 16 : 0) |
      (isFull ? 32 : 0);
    if (card.clsMask !== mask) {
      el.classList.toggle("is-active", Boolean(mask & 1));
      el.classList.toggle("is-pinned", Boolean(mask & 2));
      el.classList.toggle("is-hovered", Boolean(mask & 4));
      el.classList.toggle("is-match", Boolean(mask & 8));
      el.classList.toggle("is-dimmed", Boolean(mask & 16));
      el.classList.toggle("is-fullscreen-panel", Boolean(mask & 32));
      if (mask & 32) {
        engine.ensureFullContent(card);
        card.fullEl.hidden = false;
        const scroll = card.fullEl.querySelector?.(".node-full-scroll");
        if (scroll) scroll.scrollTop = 0;
        card.fullEl.querySelector?.("[data-exit-full]")?.focus?.({ preventScroll: true });
      } else {
        card.fullEl.hidden = true;
      }
      card.clsMask = mask;
    }
  }

  // Evict oldest hidden cards past LRU cache cap
  if (engine.domCards.size > domCacheLimit) {
    for (const [key, card] of engine.domCards.entries()) {
      if (engine.domCards.size <= domCacheLimit) break;
      if (promoted.has(key) || key === engine.pinnedKey || key === engine.immersionKey) continue;
      card.el.remove();
      engine.domCards.delete(key);
    }
  }
}
