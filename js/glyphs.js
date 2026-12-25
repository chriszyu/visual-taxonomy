/**
 * Bespoke geometric 16x16 SVG glyphs for all 6 operations, 3 domains,
 * and 54 techniques. Designed to communicate each visual mechanism
 * pictographically using crisp 1.25px strokes and minimal solid accents.
 */

const OP_GLYPHS = {
  differentiate: '<rect x="2" y="3" width="5" height="10" rx="0.8" fill="currentColor"/><rect x="9" y="3" width="5" height="10" rx="0.8" stroke="currentColor" stroke-width="1.25"/>',
  infer: '<circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.25" stroke-dasharray="2.4 2.2"/><circle cx="8" cy="8" r="1.8" fill="currentColor"/>',
  emphasize: '<circle cx="8" cy="8" r="5.8" stroke="currentColor" stroke-opacity="0.38" stroke-width="1.1"/><circle cx="8" cy="8" r="3" fill="currentColor"/>',
  connect: '<circle cx="4.5" cy="8" r="2.3" stroke="currentColor" stroke-width="1.25"/><circle cx="11.5" cy="8" r="2.3" stroke="currentColor" stroke-width="1.25"/><line x1="6.8" y1="8" x2="9.2" y2="8" stroke="currentColor" stroke-width="1.4"/>',
  transform: '<rect x="2.2" y="5" width="4.8" height="6" rx="0.8" stroke="currentColor" stroke-width="1.2"/><path d="M8.3 8h2.2M9.5 6.3L11.2 8 9.5 9.7" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12.8" cy="8" r="1.7" fill="currentColor"/>',
  reveal: '<path d="M2.2 8C3.9 5.1 5.9 3.8 8 3.8S12.1 5.1 13.8 8C12.1 10.9 10.1 12.2 8 12.2S3.9 10.9 2.2 8Z" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="8" r="2.1" fill="currentColor"/>',
};

const DOMAIN_GLYPHS = {
  feature: '<rect x="2.5" y="2.5" width="4.5" height="4.5" fill="currentColor"/><circle cx="11.2" cy="4.8" r="2.2" stroke="currentColor" stroke-width="1.2"/><polygon points="5,13.5 2.5,9.2 7.5,9.2" stroke="currentColor" stroke-width="1.2" fill="none"/><line x1="9.3" y1="11.4" x2="13.5" y2="11.4" stroke="currentColor" stroke-width="1.35"/>',
  semantic: '<rect x="2.5" y="3" width="11" height="3" rx="1" stroke="currentColor" stroke-width="1.2"/><line x1="2.5" y1="9" x2="13.5" y2="9" stroke="currentColor" stroke-width="1.25"/><line x1="2.5" y1="12.5" x2="9.5" y2="12.5" stroke="currentColor" stroke-width="1.25"/>',
  cultural: '<circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.2"/><ellipse cx="8" cy="8" rx="2.6" ry="5.5" stroke="currentColor" stroke-width="1"/><line x1="2.5" y1="8" x2="13.5" y2="8" stroke="currentColor" stroke-width="1"/>',
};

const TECH_GLYPHS = {
  // Differentiate / Feature
  "scale-break": '<rect x="2" y="3" width="7.2" height="10" rx="0.8" fill="currentColor"/><rect x="11" y="9.5" width="3" height="3.5" rx="0.5" stroke="currentColor" stroke-width="1.2"/>',
  "chromatic-opposition": '<rect x="2" y="2.5" width="12" height="11" rx="1.5" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="8" r="3.2" fill="currentColor"/>',
  "texture-contrast": '<rect x="2" y="3" width="5.5" height="10" fill="currentColor"/><path d="M9.5 3.5l4 4M9.5 7l4 4M9.5 10.5l2.5 2.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>',
  // Differentiate / Semantic
  "semantic-contrast": '<path d="M2.5 4h5v8h-5z" fill="currentColor"/><path d="M8.5 4h5v8h-5z" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 1.6"/>',
  "category-violation": '<rect x="2" y="2.5" width="3.2" height="3.2" stroke="currentColor" stroke-width="1.1"/><rect x="6.4" y="2.5" width="3.2" height="3.2" stroke="currentColor" stroke-width="1.1"/><rect x="10.8" y="2.5" width="3.2" height="3.2" stroke="currentColor" stroke-width="1.1"/><rect x="2" y="7" width="3.2" height="3.2" stroke="currentColor" stroke-width="1.1"/><circle cx="8" cy="8.6" r="1.9" fill="currentColor"/><rect x="10.8" y="7" width="3.2" height="3.2" stroke="currentColor" stroke-width="1.1"/>',
  "label-reversal": '<path d="M2.5 5.5h8.5M9 3.5l2.2 2L9 7.5M13.5 10.5H5M7 8.5l-2.2 2 2.2 2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>',
  // Differentiate / Cultural
  "subculture-code-switch": '<rect x="2.5" y="3.5" width="7" height="7" stroke="currentColor" stroke-width="1.2"/><polygon points="10.5,5.5 14,13 7,13" fill="currentColor" fill-opacity="0.9"/>',
  "era-collision": '<path d="M8 2.5v11" stroke="currentColor" stroke-width="1.2"/><rect x="2.2" y="4" width="4.4" height="8" stroke="currentColor" stroke-width="1.2"/><circle cx="11.6" cy="8" r="2.6" fill="currentColor"/>',
  "insider-marker": '<rect x="2.2" y="3" width="11.6" height="10" rx="1.2" stroke="currentColor" stroke-width="1.15"/><circle cx="10.6" cy="6.2" r="1.6" fill="currentColor"/>',

  // Infer / Feature
  "partial-occlusion": '<circle cx="6.8" cy="8" r="4.2" fill="currentColor"/><rect x="7.5" y="3.2" width="6.2" height="9.6" rx="0.8" fill="var(--node-bg, #0f1218)" stroke="currentColor" stroke-width="1.2"/>',
  "motion-trail": '<circle cx="3.8" cy="8" r="1.6" fill="currentColor" fill-opacity="0.25"/><circle cx="7.4" cy="8" r="2.1" fill="currentColor" fill-opacity="0.55"/><circle cx="11.6" cy="8" r="2.6" fill="currentColor"/>',
  "shadow-evidence": '<path d="M3 11.5h10" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><ellipse cx="9.2" cy="11.5" rx="3.8" ry="1.6" fill="currentColor" fill-opacity="0.35"/><path d="M6.2 4.5v4.5" stroke="currentColor" stroke-width="1.2" stroke-dasharray="1.8 1.8"/>',
  // Infer / Semantic
  "metonymy": '<circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.15" stroke-dasharray="2 2"/><path d="M8 2.5A5.5 5.5 0 0 1 13.5 8H8Z" fill="currentColor"/>',
  "visual-syllogism": '<circle cx="4" cy="4.8" r="1.8" stroke="currentColor" stroke-width="1.2"/><circle cx="12" cy="4.8" r="1.8" stroke="currentColor" stroke-width="1.2"/><path d="M5.5 7l2.5 2.5L10.5 7" stroke="currentColor" stroke-width="1.1"/><circle cx="8" cy="12" r="2" fill="currentColor"/>',
  "the-missing-middle": '<rect x="2" y="5" width="3.5" height="6" rx="0.5" fill="currentColor"/><rect x="10.5" y="5" width="3.5" height="6" rx="0.5" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="8" r="0.8" fill="currentColor"/>',
  // Infer / Cultural
  "ritual-cue": '<path d="M4.5 11.5h7M5.5 11.5c0-2.5 5-2.5 5 0" stroke="currentColor" stroke-width="1.2"/><path d="M6.5 7.5c0-1.5 1.2-1.8 1.2-3.2M9.5 7.5c0-1.5 1.2-1.8 1.2-3.2" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>',
  "status-signal": '<polygon points="8,2.2 9.7,6 13.8,6.4 10.7,9.1 11.6,13.2 8,11 4.4,13.2 5.3,9.1 2.2,6.4 6.3,6" stroke="currentColor" stroke-width="1.15" fill="currentColor" fill-opacity="0.28"/>',
  "nostalgia-trigger": '<rect x="2.2" y="3.5" width="11.6" height="9" rx="1" stroke="currentColor" stroke-width="1.2"/><line x1="2.2" y1="6.3" x2="13.8" y2="6.3" stroke="currentColor" stroke-width="1"/><circle cx="5.2" cy="9.4" r="1.4" stroke="currentColor" stroke-width="1.1"/><circle cx="10.8" cy="9.4" r="1.4" stroke="currentColor" stroke-width="1.1"/>',

  // Emphasize / Feature
  "isolation-in-negative-space": '<rect x="2" y="2.5" width="12" height="11" rx="1.2" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.1"/><circle cx="8" cy="8" r="1.9" fill="currentColor"/>',
  "focal-lighting": '<polygon points="8,2 13.5,13.5 2.5,13.5" fill="currentColor" fill-opacity="0.22"/><circle cx="8" cy="9.8" r="2.2" fill="currentColor"/>',
  "repetition-with-one-break": '<circle cx="3.5" cy="4.5" r="1.3" stroke="currentColor" stroke-width="1.1"/><circle cx="8" cy="4.5" r="1.3" stroke="currentColor" stroke-width="1.1"/><circle cx="12.5" cy="4.5" r="1.3" stroke="currentColor" stroke-width="1.1"/><circle cx="3.5" cy="8.5" r="1.3" stroke="currentColor" stroke-width="1.1"/><circle cx="8" cy="8.5" r="1.6" fill="currentColor"/><circle cx="12.5" cy="8.5" r="1.3" stroke="currentColor" stroke-width="1.1"/><circle cx="3.5" cy="12.2" r="1.3" stroke="currentColor" stroke-width="1.1"/><circle cx="8" cy="12.2" r="1.3" stroke="currentColor" stroke-width="1.1"/><circle cx="12.5" cy="12.2" r="1.3" stroke="currentColor" stroke-width="1.1"/>',
  // Emphasize / Semantic
  "literal-amplification": '<path d="M2.5 11.5L13.5 4.5M10 4.5h3.5V8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/><rect x="2.5" y="10" width="3.2" height="3.2" fill="currentColor"/>',
  "hyperbole-of-function": '<path d="M8 2.2v11.6M2.2 8h11.6" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><circle cx="8" cy="8" r="4.8" stroke="currentColor" stroke-width="1.2"/>',
  "name-as-image": '<path d="M3 12.5L7.6 3.5l4.6 9M4.8 9.2h5.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12.8" cy="4.5" r="1.3" fill="currentColor"/>',
  // Emphasize / Cultural
  "monumentalising-the-mundane": '<rect x="5" y="3" width="6" height="7" rx="0.8" fill="currentColor"/><rect x="3" y="11" width="10" height="2.4" stroke="currentColor" stroke-width="1.2"/>',
  "ceremonial-framing": '<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><rect x="5.8" y="5.8" width="4.4" height="4.4" fill="currentColor"/>',
  "iconic-silhouette": '<path d="M8 2.5c2.2 0 3.6 1.8 3.6 4.2 0 1.8-.9 3.3-2 4.3l.6 2.5H5.8l.6-2.5c-1.1-1-2-2.5-2-4.3C4.4 4.3 5.8 2.5 8 2.5Z" fill="currentColor"/>',

  // Connect / Feature
  "complementary-pairing": '<path d="M7.5 3A5 5 0 0 0 7.5 13Z" fill="currentColor"/><path d="M8.5 3A5 5 0 0 1 8.5 13Z" stroke="currentColor" stroke-width="1.2"/>',
  "shared-contour": '<circle cx="6" cy="8" r="3.8" stroke="currentColor" stroke-width="1.2"/><circle cx="10" cy="8" r="3.8" stroke="currentColor" stroke-width="1.2"/><path d="M8 4.8A3.8 3.8 0 0 1 8 11.2A3.8 3.8 0 0 1 8 4.8Z" fill="currentColor" fill-opacity="0.45"/>',
  "rhythm-matching": '<line x1="3" y1="12" x2="3" y2="5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><line x1="6.3" y1="12" x2="6.3" y2="7.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><line x1="9.7" y1="12" x2="9.7" y2="4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><line x1="13" y1="12" x2="13" y2="6.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
  // Connect / Semantic
  "visual-pun": '<circle cx="5.2" cy="8" r="2.8" stroke="currentColor" stroke-width="1.2"/><rect x="8.2" y="5.2" width="5.2" height="5.6" rx="1" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="8" r="1.2" fill="currentColor"/>',
  "cause-and-effect-chain": '<circle cx="3.2" cy="8" r="1.6" fill="currentColor"/><path d="M4.8 8h2.4M8.5 8h2.4" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="8" r="1.4" stroke="currentColor" stroke-width="1.2"/><circle cx="12.8" cy="8" r="1.8" fill="currentColor"/>',
  "analogy-diagram": '<circle cx="3.5" cy="4.2" r="1.4" fill="currentColor"/><circle cx="12.5" cy="4.2" r="1.4" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="12" r="1.6" fill="currentColor"/><path d="M4.7 5l2.5 5.6M11.3 5l-2.5 5.6M5 4.2h6" stroke="currentColor" stroke-width="1.1"/>',
  // Connect / Cultural
  "shared-ritual": '<circle cx="5" cy="5.5" r="1.7" fill="currentColor"/><circle cx="11" cy="5.5" r="1.7" fill="currentColor"/><path d="M2.5 12c0-2 5-2 5 0M8.5 12c0-2 5-2 5 0" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><line x1="6.7" y1="5.5" x2="9.3" y2="5.5" stroke="currentColor" stroke-width="1" stroke-dasharray="1.4 1.2"/>',
  "generational-bridge": '<path d="M2.5 11.5C4.5 5.5 11.5 5.5 13.5 11.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="3.2" cy="11.5" r="1.4" fill="currentColor"/><circle cx="12.8" cy="11.5" r="1.4" fill="currentColor"/>',
  "place-as-character": '<path d="M8 13.5s4.2-3.5 4.2-6.8a4.2 4.2 0 1 0-8.4 0c0 3.3 4.2 6.8 4.2 6.8Z" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="6.6" r="1.5" fill="currentColor"/>',

  // Transform / Feature
  "material-swap": '<polygon points="8,2.2 13,5.2 13,10.8 8,13.8 3,10.8 3,5.2" stroke="currentColor" stroke-width="1.2"/><path d="M8 2.2v11.6M3 5.2l5 2.8 5-2.8" stroke="currentColor" stroke-width="1"/><polygon points="8,8 13,5.2 13,10.8 8,13.8" fill="currentColor" fill-opacity="0.35"/>',
  "scale-shift": '<rect x="2.2" y="9.2" width="3.5" height="3.5" stroke="currentColor" stroke-width="1.15"/><path d="M6.4 9.5l3-3M7.5 6.5h2v2" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/><rect x="8.8" y="2.8" width="5" height="5" fill="currentColor"/>',
  "morph-sequence": '<rect x="2" y="5.5" width="3.2" height="5" rx="0.3" stroke="currentColor" stroke-width="1.15"/><rect x="6.4" y="5.5" width="3.2" height="5" rx="1.2" stroke="currentColor" stroke-width="1.15"/><circle cx="12.5" cy="8" r="2.2" fill="currentColor"/>',
  // Transform / Semantic
  "metaphor-made-literal": '<path d="M2.5 11h11" stroke="currentColor" stroke-width="1.2"/><path d="M8 11V4.5M5 7l3-2.5L11 7" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/><circle cx="8" cy="11" r="1.4" fill="currentColor"/>',
  "role-reversal": '<circle cx="4.5" cy="8" r="2.2" fill="currentColor"/><rect x="9.3" y="5.8" width="4.4" height="4.4" stroke="currentColor" stroke-width="1.2"/><path d="M5.5 4.2c1.8-1.5 3.8-1.5 5.2-.2M10.5 11.8c-1.8 1.5-3.8 1.5-5.2.2" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>',
  "before-after-reframe": '<rect x="2.2" y="3.2" width="5.2" height="9.6" stroke="currentColor" stroke-width="1.15"/><rect x="8.6" y="3.2" width="5.2" height="9.6" fill="currentColor" fill-opacity="0.3" stroke="currentColor" stroke-width="1.15"/>',
  // Transform / Cultural
  "tradition-remixed": '<polygon points="8,2.5 13,12.5 3,12.5" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="9.2" r="2.2" fill="currentColor"/>',
  "vernacular-elevated": '<path d="M3 13h10M4.5 13v-2h7v2" stroke="currentColor" stroke-width="1.2"/><rect x="5" y="3.2" width="6" height="6" rx="0.8" stroke="currentColor" stroke-width="1.2"/><line x1="6.8" y1="6.2" x2="9.2" y2="6.2" stroke="currentColor" stroke-width="1.2"/>',
  "myth-retold": '<path d="M3 12.5c0-5 2.5-8.5 5-8.5s5 3.5 5 8.5" stroke="currentColor" stroke-width="1.2"/><path d="M5.5 12.5c0-3 1.2-5 2.5-5s2.5 2 2.5 5" fill="currentColor" fill-opacity="0.4"/>',

  // Reveal / Feature
  "layer-peel": '<rect x="2.5" y="3" width="10" height="10" rx="1" stroke="currentColor" stroke-width="1.2"/><path d="M8.5 13L12.5 9h-4v4Z" fill="currentColor"/><path d="M12.5 9V3" stroke="currentColor" stroke-width="1.2"/>',
  "x-ray-cutaway": '<circle cx="8" cy="8" r="5.3" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="8" r="2.8" stroke="currentColor" stroke-width="1" stroke-dasharray="1.8 1.5"/><circle cx="8" cy="8" r="1.2" fill="currentColor"/>',
  "light-sweep": '<rect x="2" y="3" width="12" height="10" rx="1" stroke="currentColor" stroke-width="1.15"/><polygon points="5,13 9.5,3 12.5,3 8,13" fill="currentColor" fill-opacity="0.55"/>',
  // Reveal / Semantic
  "hidden-label": '<rect x="2.2" y="4" width="11.6" height="8" rx="1" stroke="currentColor" stroke-width="1.2"/><rect x="4.5" y="6.8" width="7" height="2.4" fill="currentColor" fill-opacity="0.28"/><circle cx="11.2" cy="8" r="1" fill="currentColor"/>',
  "double-reading": '<path d="M2.5 12.5c1.5-5.5 4.2-8.5 5.5-8.5s4 3 5.5 8.5" stroke="currentColor" stroke-width="1.2"/><circle cx="5.7" cy="8.2" r="1.4" fill="currentColor"/><circle cx="10.3" cy="8.2" r="1.4" fill="currentColor"/>',
  "data-made-visible": '<rect x="2.6" y="8.6" width="2.4" height="4.4" fill="currentColor" fill-opacity="0.45"/><rect x="6.8" y="5.6" width="2.4" height="7.4" fill="currentColor" fill-opacity="0.72"/><rect x="11" y="3" width="2.4" height="10" fill="currentColor"/>',
  // Reveal / Cultural
  "behind-the-curtain": '<path d="M2.5 3h3v10h-3M13.5 3h-3v10h3" stroke="currentColor" stroke-width="1.2" fill="currentColor" fill-opacity="0.25"/><circle cx="8" cy="8" r="1.7" fill="currentColor"/>',
  "archive-unearthed": '<rect x="2.5" y="4.5" width="9" height="8" rx="0.8" stroke="currentColor" stroke-width="1.2"/><path d="M4.5 4.5v-1.8h9v8h-1.8" stroke="currentColor" stroke-width="1.15"/><line x1="4.8" y1="8.2" x2="9.2" y2="8.2" stroke="currentColor" stroke-width="1.1"/>',
  "process-as-proof": '<rect x="2.2" y="4.5" width="3" height="7" rx="0.4" stroke="currentColor" stroke-width="1.1"/><rect x="6.5" y="4.5" width="3" height="7" rx="0.4" fill="currentColor" fill-opacity="0.4" stroke="currentColor" stroke-width="1.1"/><rect x="10.8" y="4.5" width="3" height="7" rx="0.4" fill="currentColor"/>',
};

export function glyphSvg(kind, id, className = "glyph") {
  let inner = "";
  if (kind === "operation") inner = OP_GLYPHS[id] || OP_GLYPHS.differentiate;
  else if (kind === "domain") inner = DOMAIN_GLYPHS[id] || DOMAIN_GLYPHS.feature;
  else inner = TECH_GLYPHS[id] || OP_GLYPHS.infer;
  return `<svg class="${className}" viewBox="0 0 16 16" fill="none" aria-hidden="true">${inner}</svg>`;
}
