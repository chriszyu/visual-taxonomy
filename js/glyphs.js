/**
 * Bespoke geometric 16x16 SVG glyphs for all 6 Storytelling Intents,
 * 12 Decision Routes, and 36 Visual Storytelling Moves.
 */

const OP_GLYPHS = {
  orient: '<circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.2"/><path d="M8 2.5v2M8 11.5v2M2.5 8h2M11.5 8h2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><circle cx="8" cy="8" r="1.5" fill="currentColor"/>',
  focus: '<circle cx="8" cy="8" r="5.8" stroke="currentColor" stroke-opacity="0.38" stroke-width="1.1"/><circle cx="8" cy="8" r="3" fill="currentColor"/>',
  contrast: '<rect x="2" y="3" width="5" height="10" rx="0.8" fill="currentColor"/><rect x="9" y="3" width="5" height="10" rx="0.8" stroke="currentColor" stroke-width="1.25"/>',
  progress: '<rect x="2.2" y="5" width="4.5" height="6" rx="0.8" stroke="currentColor" stroke-width="1.2"/><path d="M8.1 8h2.3M9.4 6.3L11.1 8 9.4 9.7" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12.9" cy="8" r="1.7" fill="currentColor"/>',
  reveal: '<path d="M2.2 8C3.9 5.1 5.9 3.8 8 3.8S12.1 5.1 13.8 8C12.1 10.9 10.1 12.2 8 12.2S3.9 10.9 2.2 8Z" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="8" r="2.1" fill="currentColor"/>',
  connect: '<circle cx="4.5" cy="8" r="2.3" stroke="currentColor" stroke-width="1.25"/><circle cx="11.5" cy="8" r="2.3" stroke="currentColor" stroke-width="1.25"/><line x1="6.8" y1="8" x2="9.2" y2="8" stroke="currentColor" stroke-width="1.4"/>',
};

const ROUTE_GLYPHS = {
  spatial: '<rect x="2.2" y="2.8" width="11.6" height="10.4" rx="1" stroke="currentColor" stroke-width="1.15"/><path d="M2.2 10.5L6.5 6.8l3 2.4 4.3-3.4" stroke="currentColor" stroke-width="1.15" stroke-linejoin="round"/>',
  structural: '<line x1="3" y1="4" x2="13" y2="4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><line x1="3" y1="8" x2="10.5" y2="8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><line x1="3" y1="12" x2="8" y2="12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
  staging: '<rect x="2.2" y="2.8" width="11.6" height="10.4" rx="1.2" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.1"/><circle cx="8" cy="8" r="2.3" fill="currentColor"/>',
  geometry: '<polygon points="8,2.4 13.4,12.8 2.6,12.8" stroke="currentColor" stroke-width="1.2" fill="none"/><circle cx="8" cy="9.4" r="1.4" fill="currentColor"/>',
  sensory: '<circle cx="6.2" cy="8" r="3.6" fill="currentColor"/><circle cx="10.2" cy="8" r="3.6" stroke="currentColor" stroke-width="1.2"/>',
  narrative: '<rect x="2.2" y="3.5" width="5" height="9" rx="0.8" stroke="currentColor" stroke-width="1.15"/><rect x="8.8" y="3.5" width="5" height="9" rx="0.8" fill="currentColor" fill-opacity="0.35" stroke="currentColor" stroke-width="1.15"/>',
  continuity: '<path d="M2.6 10.5C4.5 5 11.5 5 13.4 10.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="3" cy="10.5" r="1.4" fill="currentColor"/><circle cx="13" cy="10.5" r="1.4" fill="currentColor"/>',
  pacing: '<line x1="3" y1="12" x2="3" y2="5.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><line x1="6.5" y1="12" x2="6.5" y2="5.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><line x1="10" y1="12" x2="10" y2="5.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><line x1="13.2" y1="12" x2="13.2" y2="3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  progressive: '<rect x="2.5" y="3" width="10.5" height="10" rx="1" stroke="currentColor" stroke-width="1.2"/><path d="M8.5 13L13 8.5H8.5V13Z" fill="currentColor"/>',
  inference: '<circle cx="8" cy="8" r="5.3" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2.3 2"/><circle cx="8" cy="8" r="1.8" fill="currentColor"/>',
  callback: '<circle cx="4.8" cy="5.5" r="2" fill="currentColor"/><circle cx="11.2" cy="10.5" r="2" stroke="currentColor" stroke-width="1.2"/><path d="M6.8 6.5c2 0.8 2.6 1.8 2.8 2.5" stroke="currentColor" stroke-width="1.15" stroke-dasharray="1.6 1.4"/>',
  bridge: '<path d="M2.5 11.2c1.8-4.8 9.2-4.8 11 0" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><line x1="2.5" y1="12" x2="13.5" y2="12" stroke="currentColor" stroke-width="1.1" stroke-opacity="0.55"/>',
};

const MOVE_GLYPHS = {
  // Orient
  "deep-establishing": '<rect x="2" y="3" width="12" height="10" rx="1" stroke="currentColor" stroke-width="1.15"/><path d="M2 10.5l4-3.5 3 2.5 5-4" stroke="currentColor" stroke-width="1.15" stroke-linejoin="round"/><circle cx="10.8" cy="5.2" r="1.2" fill="currentColor"/>',
  "spatial-index": '<circle cx="4.5" cy="4.8" r="1.4" fill="currentColor"/><circle cx="11.5" cy="4.8" r="1.4" stroke="currentColor" stroke-width="1.15"/><circle cx="8" cy="11.2" r="1.5" fill="currentColor"/><path d="M5.5 5.8l2 4.2M10.5 5.8l-2 4.2M6 4.8h4" stroke="currentColor" stroke-width="1"/>',
  "high-key-clarity": '<rect x="2.2" y="2.8" width="11.6" height="10.4" rx="1.2" stroke="currentColor" stroke-width="1.15"/><line x1="4.8" y1="6.4" x2="11.2" y2="6.4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><line x1="4.8" y1="9.6" x2="9" y2="9.6" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>',
  "martini-glass-arc": '<path d="M3 3h10L8.8 8v5M7.2 8v5M5.5 13h5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>',
  "tacit-landmark": '<path d="M2.5 5.5V2.5h3M10.5 2.5h3v3M13.5 10.5v3h-3M5.5 13.5h-3v-3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><circle cx="8" cy="8" r="1.5" fill="currentColor"/>',
  "consistent-eyeline": '<line x1="2" y1="8" x2="14" y2="8" stroke="currentColor" stroke-width="1.1" stroke-dasharray="2 1.8"/><circle cx="4.6" cy="8" r="1.5" stroke="currentColor" stroke-width="1.15"/><circle cx="11.4" cy="8" r="1.7" fill="currentColor"/>',

  // Focus
  "negative-space-isolation": '<rect x="2" y="2.5" width="12" height="11" rx="1.2" stroke="currentColor" stroke-opacity="0.42" stroke-width="1.1"/><circle cx="8" cy="8" r="1.9" fill="currentColor"/>',
  "chiaroscuro-pool": '<polygon points="8,2 13.5,13.5 2.5,13.5" fill="currentColor" fill-opacity="0.22"/><circle cx="8" cy="9.8" r="2.2" fill="currentColor"/>',
  "ambient-light-sweep": '<rect x="2" y="3" width="12" height="10" rx="1" stroke="currentColor" stroke-width="1.15"/><polygon points="5,13 9.5,3 12.5,3 8,13" fill="currentColor" fill-opacity="0.5"/>',
  "scale-dominance": '<rect x="2" y="3" width="7.2" height="10" rx="0.8" fill="currentColor"/><rect x="11" y="9.5" width="3" height="3.5" rx="0.5" stroke="currentColor" stroke-width="1.2"/>',
  "leading-lines": '<path d="M2 13L8 7l6 6M2 9.5L8 4.5l6 5" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round"/><circle cx="8" cy="4.2" r="1.4" fill="currentColor"/>',
  "type-as-protagonist": '<path d="M3 12.5L7.6 3.5l4.6 9M4.8 9.2h5.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12.8" cy="4.5" r="1.3" fill="currentColor"/>',

  // Contrast
  "chromatic-anchor": '<rect x="2" y="2.5" width="12" height="11" rx="1.5" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="8" r="3.2" fill="currentColor"/>',
  "tactile-friction": '<rect x="2" y="3" width="5.5" height="10" fill="currentColor"/><path d="M9.5 3.5l4 4M9.5 7l4 4M9.5 10.5l2.5 2.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>',
  "edge-instability": '<rect x="2" y="2.5" width="12" height="11" rx="1" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.1"/><polygon points="10.8,8.5 13.6,12.8 8.4,12.8" fill="currentColor"/>',
  "contrast-sparkline": '<path d="M2 10.5L5.2 5l2.8 6.2L11 4l3 5.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>',
  "word-image-counterpoint": '<path d="M2.5 5.5h8.5M9 3.5l2.2 2L9 7.5M13.5 10.5H5M7 8.5l-2.2 2 2.2 2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>',
  "category-subversion": '<rect x="2" y="3" width="3.2" height="3.2" stroke="currentColor" stroke-width="1.1"/><rect x="6.4" y="3" width="3.2" height="3.2" stroke="currentColor" stroke-width="1.1"/><rect x="10.8" y="3" width="3.2" height="3.2" stroke="currentColor" stroke-width="1.1"/><rect x="2" y="8" width="3.2" height="3.2" stroke="currentColor" stroke-width="1.1"/><circle cx="8" cy="9.6" r="2" fill="currentColor"/><rect x="10.8" y="8" width="3.2" height="3.2" stroke="currentColor" stroke-width="1.1"/>',

  // Progress
  "object-constancy-morph": '<rect x="2" y="5.5" width="3.2" height="5" rx="0.3" stroke="currentColor" stroke-width="1.15"/><rect x="6.4" y="5.5" width="3.2" height="5" rx="1.2" stroke="currentColor" stroke-width="1.15"/><circle cx="12.5" cy="8" r="2.2" fill="currentColor"/>',
  "match-cut": '<path d="M7.5 3A5 5 0 0 0 7.5 13Z" fill="currentColor"/><path d="M8.5 3A5 5 0 0 1 8.5 13Z" stroke="currentColor" stroke-width="1.2"/>',
  "scroll-choreography": '<rect x="5" y="2.4" width="6" height="11.2" rx="3" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="6" r="1.4" fill="currentColor"/><path d="M8 9.2v2.2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>',
  "rhythm-with-break": '<circle cx="3.5" cy="8" r="1.3" stroke="currentColor" stroke-width="1.1"/><circle cx="7.2" cy="8" r="1.3" stroke="currentColor" stroke-width="1.1"/><circle cx="11.6" cy="8" r="2.3" fill="currentColor"/>',
  "arrested-motion": '<circle cx="3.8" cy="8" r="1.5" fill="currentColor" fill-opacity="0.25"/><circle cx="7.4" cy="8" r="2" fill="currentColor" fill-opacity="0.55"/><circle cx="11.6" cy="8" r="2.5" fill="currentColor"/>',
  "aspect-linger": '<rect x="2.2" y="3.5" width="4.5" height="9" rx="0.6" stroke="currentColor" stroke-width="1.15"/><rect x="9.3" y="3.5" width="4.5" height="9" rx="0.6" stroke="currentColor" stroke-width="1.15" fill="currentColor" fill-opacity="0.22"/>',

  // Reveal
  "zoom-as-navigation": '<circle cx="7.4" cy="7.4" r="4.6" stroke="currentColor" stroke-width="1.2"/><circle cx="7.4" cy="7.4" r="1.8" fill="currentColor"/><line x1="10.8" y1="10.8" x2="13.8" y2="13.8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
  "layer-peel": '<rect x="2.5" y="3" width="10" height="10" rx="1" stroke="currentColor" stroke-width="1.2"/><path d="M8.5 13L12.5 9h-4v4Z" fill="currentColor"/><path d="M12.5 9V3" stroke="currentColor" stroke-width="1.2"/>',
  "partial-occlusion": '<circle cx="6.8" cy="8" r="4.2" fill="currentColor"/><rect x="7.5" y="3.2" width="6.2" height="9.6" rx="0.8" fill="var(--node-bg, #0f1218)" stroke="currentColor" stroke-width="1.2"/>',
  "before-after-gap": '<rect x="2.2" y="3.2" width="5" height="9.6" stroke="currentColor" stroke-width="1.15"/><rect x="8.8" y="3.2" width="5" height="9.6" fill="currentColor" fill-opacity="0.32" stroke="currentColor" stroke-width="1.15"/>',
  "process-as-proof": '<rect x="2.2" y="4.5" width="3" height="7" rx="0.4" stroke="currentColor" stroke-width="1.1"/><rect x="6.5" y="4.5" width="3" height="7" rx="0.4" fill="currentColor" fill-opacity="0.4" stroke="currentColor" stroke-width="1.1"/><rect x="10.8" y="4.5" width="3" height="7" rx="0.4" fill="currentColor"/>',
  "silhouette-clue": '<path d="M3 11.5h10" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><ellipse cx="9.2" cy="11.5" rx="3.8" ry="1.6" fill="currentColor" fill-opacity="0.38"/><path d="M6.2 4.5v4.5" stroke="currentColor" stroke-width="1.2" stroke-dasharray="1.8 1.8"/>',

  // Connect
  "motif-echo": '<circle cx="5" cy="8" r="2.2" fill="currentColor"/><circle cx="11" cy="8" r="2.2" stroke="currentColor" stroke-width="1.2"/><circle cx="11" cy="8" r="4" stroke="currentColor" stroke-opacity="0.35" stroke-width="1"/>',
  "palette-thread": '<rect x="2.2" y="4.5" width="3.2" height="7" rx="0.6" fill="currentColor" fill-opacity="0.35"/><rect x="6.4" y="4.5" width="3.2" height="7" rx="0.6" fill="currentColor" fill-opacity="0.68"/><rect x="10.6" y="4.5" width="3.2" height="7" rx="0.6" fill="currentColor"/>',
  "parallel-composition": '<rect x="2.2" y="3.5" width="4.8" height="9" rx="0.8" stroke="currentColor" stroke-width="1.15"/><circle cx="4.6" cy="8" r="1.2" fill="currentColor"/><rect x="9" y="3.5" width="4.8" height="9" rx="0.8" stroke="currentColor" stroke-width="1.15"/><circle cx="11.4" cy="8" r="1.2" fill="currentColor"/>',
  "visual-metaphor": '<polygon points="8,2.2 13,5.2 13,10.8 8,13.8 3,10.8 3,5.2" stroke="currentColor" stroke-width="1.2"/><path d="M8 2.2v11.6M3 5.2l5 2.8 5-2.8" stroke="currentColor" stroke-width="1"/>',
  "ceremonial-elevation": '<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><rect x="5.8" y="5.8" width="4.4" height="4.4" fill="currentColor"/>',
  "era-and-code-echo": '<rect x="2.2" y="3.5" width="11.6" height="9" rx="1" stroke="currentColor" stroke-width="1.2"/><line x1="2.2" y1="6.3" x2="13.8" y2="6.3" stroke="currentColor" stroke-width="1"/><circle cx="5.2" cy="9.4" r="1.4" stroke="currentColor" stroke-width="1.1"/><circle cx="10.8" cy="9.4" r="1.4" stroke="currentColor" stroke-width="1.1"/>',
};

export function glyphSvg(kind, id, className = "glyph") {
  let inner = "";
  if (kind === "operation") inner = OP_GLYPHS[id] || OP_GLYPHS.orient;
  else if (kind === "domain") inner = ROUTE_GLYPHS[id] || ROUTE_GLYPHS.spatial;
  else inner = id ? (MOVE_GLYPHS[id] || OP_GLYPHS.orient) : '<circle cx="8" cy="8" r="4.5" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 2"/>';
  return `<svg class="${className}" viewBox="0 0 16 16" fill="none" aria-hidden="true">${inner}</svg>`;
}
