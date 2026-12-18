// Glyphs and escaping for the chat-first UI. Pure: every function returns a string.
//
// Status is always shape + word + colour (spec 2.5): the four verdict bands each get
// their own shape, and the colour comes from CSS (`.gl { color: var(--vc) }`, with --vc
// set per `[data-band]`), never from this file.

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Escape text for HTML content or a double- or single-quoted attribute. */
export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

const STROKE = 'stroke="currentColor" stroke-width="2"';
const CAP = 'stroke-linecap="round" stroke-linejoin="round"';
const TRIANGLE_BANG =
  `<path d="M12 3l9 16H3l9-16z" fill="none" ${STROKE} stroke-linejoin="round"/>` +
  `<path d="M12 10v4M12 17v.5" ${STROKE} stroke-linecap="round"/>`;

// Outline icons ported from the mockup's `P` table. The status glyphs (scam, caution,
// legit) are not here: they became the four band glyphs below.
const ICONS = {
  shield: '<path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z" fill="currentColor" opacity=".18"/><path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M8.8 12l2.2 2.2 4.2-4.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  plus: '<path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  search: '<circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 16l4 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  clip: '<path d="M20 11.5l-7.8 7.8a5 5 0 01-7-7L13 4.5a3.4 3.4 0 014.8 4.8l-7.7 7.7a1.7 1.7 0 01-2.4-2.4l7-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M5.5 11a6.5 6.5 0 0013 0M12 17.5V21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/>',
  chev: '<path d="M7 10l5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  right: '<path d="M10 7l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2" fill="none" stroke="currentColor" stroke-width="2"/>',
  share: '<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M5 13v5a2 2 0 002 2h10a2 2 0 002-2v-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  speak: '<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5H4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  up2: '<path d="M7 11v9H4v-9h3zm0 0l4-7c1.5 0 2.5 1 2.2 2.6L12.6 10H18a2 2 0 012 2.3l-1.2 6A2 2 0 0116.8 20H7" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  book: '<path d="M4 5.5A2.5 2.5 0 016.5 3H20v15H6.5A2.5 2.5 0 004 20.5v-15zM4 20.5A2.5 2.5 0 006.5 23H20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" transform="translate(0 -1.5)"/>',
  gear: '<circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  focus: '<rect x="3" y="4" width="18" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8.5 9h7M8.5 12h7M8.5 15h4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M14 4v16" stroke="currentColor" stroke-width="2"/>',
  side: '<rect x="3" y="4" width="18" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 4v16" stroke="currentColor" stroke-width="2"/>',
  store: '<path d="M4 9l1.5-5h13L20 9M4 9h16M4 9v11h16V9M9 20v-6h6v6" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  msg: '<path d="M4 5h16v11H9l-5 4V5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  recall: TRIANGLE_BANG,
  warn: TRIANGLE_BANG,
  bldg: '<path d="M4 21V5l8-2v18M12 8h8v13M2 21h20M7.5 8h1M7.5 12h1M7.5 16h1M15.5 12h1M15.5 16h1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  box: '<path d="M3 7.5L12 3l9 4.5v9L12 21l-9-4.5v-9zM3 7.5L12 12l9-4.5M12 12v9" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  clock: '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  dots: '<circle cx="5" cy="12" r="1.8" fill="currentColor"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><circle cx="19" cy="12" r="1.8" fill="currentColor"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 10.5V8a4 4 0 018 0v2.5" fill="none" stroke="currentColor" stroke-width="2"/>',
  x: '<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  // Step states: each pairs with a word (Done, Working…, Next / Asks you first).
  done: '<circle cx="12" cy="12" r="9.5" fill="currentColor" opacity=".15"/><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M7.8 12.3l2.8 2.8 5.6-5.9" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  queued: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="2.5 3"/>',
  run: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2" opacity=".22"/><path class="spin" d="M12 3a9 9 0 019 9" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>',
  minus: '<circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 12h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
};

export const ICON_NAMES = Object.keys(ICONS);

/**
 * An inline 24x24 icon. Decorative (`aria-hidden`) unless a label is given.
 * Unknown names render nothing rather than breaking the surrounding message.
 */
export function icon(name, label, cls = "ico") {
  if (!Object.hasOwn(ICONS, name)) return "";
  const a11y = label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"';
  return `<svg class="${esc(cls)}" viewBox="0 0 24 24" ${a11y}>${ICONS[name]}</svg>`;
}

/** The four verdict bands (spec 5.1): the plain label is the only wording the UI shows. */
export const BANDS = {
  red: { label: "Likely a scam", rubric: "Scam pattern match", shape: "octagon" },
  orange: { label: "Several red flags", rubric: "Multiple red flags", shape: "triangle" },
  yellow: { label: "Be careful", rubric: "Caution", shape: "diamond" },
  green: { label: "No warning signs found", rubric: "No adverse findings", shape: "circle" },
};

export const STILL_FORMING = "Still forming";

// The mark inside each shape is drawn in the glyph ink: `--gi` when a theme sets it,
// else the page background, which contrasts with every band colour in both themes.
const INK = "var(--gi,var(--bg,#fff))";
const MARK = (d) => `<path d="${d}" fill="none" style="stroke:${INK}" stroke-width="2.4" ${CAP}/>`;
const DOT = (cy, r) => `<circle cx="12" cy="${cy}" r="${r}" style="fill:${INK}"/>`;

const SHAPES = {
  // Octagon with "!".
  octagon:
    '<path d="M8.1 2.5h7.8l5.6 5.6v7.8l-5.6 5.6H8.1l-5.6-5.6V8.1z" fill="currentColor"/>' +
    MARK("M12 7v6.2") + DOT(16.8, 1.4),
  // Triangle with "!".
  triangle:
    '<path d="M12 2.8l10 17.4H2L12 2.8z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>' +
    MARK("M12 9v5") + DOT(17.2, 1.3),
  // Diamond with "?".
  diamond:
    '<path d="M12 1.8l10.2 10.2L12 22.2 1.8 12z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>' +
    MARK("M9.4 9.4a2.7 2.7 0 1 1 3.9 2.4c-.9.5-1.3 1-1.3 2") + DOT(17, 1.2),
  // Circle with a check.
  circle:
    '<circle cx="12" cy="12" r="10" fill="currentColor"/>' +
    MARK("M7.3 12.3l3.1 3.1 6.3-6.6"),
  // Dashed ring: no verdict yet.
  ring: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="2.5 3"/>',
};

/**
 * The glyph for a verdict band, or a dashed ring for `null` (still forming).
 * Labelled with the band's plain label unless `decorative` (use that when the label
 * is printed next to it). `label` overrides the default accessible name.
 */
export function verdictGlyph(band, cls = "gl", { decorative = false, label } = {}) {
  const meta = Object.hasOwn(BANDS, band) ? BANDS[band] : null;
  const shape = meta ? meta.shape : "ring";
  const name = label ?? (meta ? meta.label : STILL_FORMING);
  const a11y = decorative ? 'aria-hidden="true"' : `role="img" aria-label="${esc(name)}"`;
  return `<svg class="${esc(cls)}" viewBox="0 0 24 24" data-band="${meta ? band : "none"}" data-shape="${shape}" ${a11y}>${SHAPES[shape]}</svg>`;
}
