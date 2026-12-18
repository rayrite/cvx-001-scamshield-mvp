// Render the three independent indicators (verdict, confidence, ripeness) as HTML
// strings: full cards, the compact pill row, and the "Your call" gate card.
//
// Input is the server's indicators object (spec 5.1):
//   {verdict:{band,label,rubric}, confidence:{level,basis}, ripeness:{level,basis,score},
//    final, recommend}
// A null level is "Not reported": no meter, no scale, never a guess. The band's words
// come from glyphs.js, not from the server, so the UI can never print "legitimate".
// Model and user text goes through esc(); the static copy below is trusted markup.

import { esc, icon, verdictGlyph, BANDS, STILL_FORMING } from "./glyphs.js";

// Copy, verbatim from the spec: ripeness headlines (5.2), recommendations (5.4),
// definitions (8).
export const RIPE_COPY = {
  low: { word: "Low", say: "No, it's settled", short: "settled" },
  medium: { word: "Medium", say: "Maybe, a loose end or two", short: "loose ends" },
  high: { word: "High", say: "Yes, likely to find more", short: "more to find" },
};

export const REC_COPY = {
  high: "We suggest digging deeper: there are open threads likely to change or firm up the answer.",
  medium: "Either choice is reasonable: one loose end is left, but the picture is fairly clear.",
  low: "We suggest wrapping up: the answer is already settled, so more digging is unlikely to change it.",
};

export const DEFS = {
  verdict: "Our overall reading of the evidence. A snapshot, not a certificate.",
  confidence: "How well the evidence backs up the finding. High means several independent sources agree, including at least one official record. Low means thin or single-source evidence.",
  ripeness: "Whether more research would likely turn up something new. It is separate from how bad things look: a scam can be certain and settled, and a fine shop can still have loose ends.",
};

/** The line that goes with the three cards in the answer (spec 4.4). */
export const SEPARATE_NOTE =
  "These three are scored separately on purpose: a scam can be certain <i>and</i> settled; a good shop can still have loose ends.";

const DEFAULT_COST = "Usually 1–5 minutes";
const NOT_REPORTED = "Not reported";
const LEVELS = ["low", "medium", "high"];
const CONF_N = { low: 1, medium: 2, high: 3 };
const WORD = { low: "Low", medium: "Medium", high: "High" };
const PHASES = ["checking", "gate", "final"];

// ------------------------------------------------------------------ normalizing

const level = (x) => {
  const s = typeof x === "string" ? x.trim().toLowerCase() : "";
  return LEVELS.includes(s) ? s : null;
};
const text = (x) => (typeof x === "string" && x.trim() ? x.trim() : null);

/** Whatever arrives, a complete shape: unknown or missing parts are null, never invented. */
function norm(ind) {
  const i = ind && typeof ind === "object" ? ind : {};
  const v = i.verdict && typeof i.verdict === "object" ? i.verdict : {};
  const c = i.confidence && typeof i.confidence === "object" ? i.confidence : {};
  const r = i.ripeness && typeof i.ripeness === "object" ? i.ripeness : {};
  return {
    band: Object.hasOwn(BANDS, v.band) ? v.band : null,
    conf: { level: level(c.level), basis: text(c.basis) },
    ripe: { level: level(r.level), basis: text(r.basis), score: Number.isFinite(r.score) ? r.score : null },
    final: i.final === true,
    recommend: i.recommend === "wrap" ? "wrap" : "dig",
  };
}

const phaseOf = (phase, n) => (PHASES.includes(phase) ? phase : n.final ? "final" : "checking");

const sofar = (phase) => (phase === "final" ? "" : '<span class="sofar">SO FAR</span>');
const notReported = '<span class="nr">Not reported</span>';
// In the compact row (phones, and Classic beside its sidebar) a missing level shrinks to a muted
// dash so the row fits 390 px, and the words stay for screen readers (R28). Everywhere else the
// full "Not reported" is printed.
const NOT_REPORTED_SHORT = '<span aria-hidden="true">—</span><span class="sr">Not reported</span>';

// ------------------------------------------------------------------ cards

function confViz(lvl) {
  const cells = [1, 2, 3].map((k) => `<i${k <= CONF_N[lvl] ? ' class="f"' : ""}></i>`).join("");
  return `<div class="meter" role="img" aria-label="Confidence ${WORD[lvl]}, ${CONF_N[lvl]} of 3">${cells}</div>` +
    '<div class="scale-l" aria-hidden="true"><span>Low</span><span>Medium</span><span>High</span></div>';
}

function ripeViz(lvl) {
  const steps = LEVELS.map((k) => `<span${k === lvl ? ' class="on"' : ""}>${RIPE_COPY[k].word}</span>`).join("");
  return `<div class="rscale" role="img" aria-label="Ripeness ${WORD[lvl]} on a scale of Low, Medium, High">${steps}</div>`;
}

// "Was Medium at your call": only in the answer, and only when both ends are reported.
function was(phase, now, atGate) {
  if (phase !== "final" || !now || !atGate || now === atGate) return "";
  return `<div class="traj">${icon("clock")} Was <b>${WORD[atGate]}</b> at your call</div>`;
}

const details = (def) => `<details><summary>What does this mean?</summary>${def}</details>`;
const basis = (...parts) => {
  const body = parts.map(text).filter(Boolean).map(esc).join(" ");
  return body ? `<p class="basis">${body}</p>` : "";
};

function verdictCard(n, phase) {
  let val;
  if (n.band) {
    const lean = phase === "final" ? "" : '<span class="k">Leaning:</span> ';
    val = `${verdictGlyph(n.band, "gl", { decorative: true })}${lean}${BANDS[n.band].label}`;
  } else if (phase === "final") {
    val = notReported;
  } else {
    val = `${verdictGlyph(null, "gl", { decorative: true })}${STILL_FORMING}`;
  }
  const band = n.band ? ` data-band="${n.band}"` : "";
  return `<div class="ind" data-kind="verdict"${band}>` +
    '<div class="lab">What we found <span class="mono">verdict</span></div>' +
    `<div class="val">${val} ${sofar(phase)}</div>${details(DEFS.verdict)}</div>`;
}

function confidenceCard(n, phase, { gate, extra } = {}) {
  const lvl = n.conf.level;
  return '<div class="ind" data-kind="confidence">' +
    '<div class="lab">How sure we are <span class="mono">confidence</span></div>' +
    `<div class="val">${lvl ? WORD[lvl] : notReported} ${sofar(phase)}</div>` +
    `${lvl ? confViz(lvl) : ""}${basis(n.conf.basis, extra)}${was(phase, lvl, gate?.conf.level)}` +
    `${details(DEFS.confidence)}</div>`;
}

function ripenessCard(n, phase, { gate } = {}) {
  const lvl = n.ripe.level;
  const gauge = n.ripe.score === null ? "" : ` · gauge ${n.ripe.score}/100`;
  return '<div class="ind" data-kind="ripeness">' +
    `<div class="lab">Worth digging more? <span class="mono">ripeness${gauge}</span></div>` +
    `<div class="val">${lvl ? RIPE_COPY[lvl].say : notReported} ${sofar(phase)}</div>` +
    `${lvl ? ripeViz(lvl) : ""}${basis(n.ripe.basis)}${was(phase, lvl, gate?.ripe.level)}` +
    `${details(DEFS.ripeness)}</div>`;
}

/**
 * The three indicator cards. `phase` is "checking" | "gate" | "final" (default: "final"
 * when ind.final, else "checking"); before the final answer each card carries SO FAR.
 * In the final phase, `gateInd` (the indicators at the user's last call) adds
 * "Was <Level> at your call" to any card that moved.
 */
export function indicatorCards(ind, { phase, gateInd, narrow = false } = {}) {
  const n = norm(ind);
  const p = phaseOf(phase, n);
  const gate = gateInd ? norm(gateInd) : null;
  return `<div class="inds${narrow ? " narrow" : ""}">` +
    verdictCard(n, p) + confidenceCard(n, p, { gate }) + ripenessCard(n, p, { gate }) + "</div>";
}

// ------------------------------------------------------------------ compact row

function verdictPill(n, phase, compact) {
  if (compact) {
    // Icon-only on phones: the glyph itself carries the accessible name.
    if (n.band) return verdictGlyph(n.band, "gl");
    return phase === "final" ? `<span class="k">${NOT_REPORTED_SHORT}</span>` : verdictGlyph(null, "gl");
  }
  if (n.band) return `${verdictGlyph(n.band, "gl", { decorative: true })}${BANDS[n.band].label}`;
  return phase === "final"
    ? '<span class="k">Not reported</span>'
    : `${verdictGlyph(null, "gl", { decorative: true })}${STILL_FORMING}`;
}

/**
 * The three compact pills: verdict, "How sure", "Dig more?". `compact` is the phone
 * layout (icon-only verdict, "Sure", no trailing word, a missing level as a dash with the
 * words hidden). Before the final answer each pill carries SO FAR, except in compact mode,
 * where the group label says it instead.
 */
export function compactRow(ind, { phase, compact = false } = {}) {
  const n = norm(ind);
  const p = phaseOf(phase, n);
  const tag = compact ? "" : sofar(p);

  const confLevel = n.conf.level;
  const mm = confLevel
    ? `<span class="mm" aria-hidden="true">${[1, 2, 3].map((k) => `<i${k <= CONF_N[confLevel] ? ' class="f"' : ""}></i>`).join("")}</span>`
    : "";

  const ripeLevel = n.ripe.level;
  const mr = ripeLevel
    ? `<span class="mr" aria-hidden="true">${LEVELS.map((k) => `<i${LEVELS.indexOf(k) <= LEVELS.indexOf(ripeLevel) ? ' class="f"' : ""}></i>`).join("")}</span>`
    : "";
  const short = ripeLevel && !compact ? `<span class="k">· ${RIPE_COPY[ripeLevel].short}</span>` : "";

  const band = n.band ? ` data-band="${n.band}"` : "";
  const none = `<b class="nr">${compact ? NOT_REPORTED_SHORT : NOT_REPORTED}</b>`;
  return `<div class="irow" role="group" aria-label="Indicators${p === "final" ? "" : " so far"}">` +
    `<span class="ipill" data-kind="verdict"${band}>${verdictPill(n, p, compact)}${tag}</span>` +
    `<span class="ipill" data-kind="confidence"><span class="k">${compact ? "Sure" : "How sure:"}</span>` +
    `${confLevel ? `<b>${WORD[confLevel]}</b>` : none}${mm}${tag}</span>` +
    `<span class="ipill" data-kind="ripeness"><span class="k">Dig more?</span>` +
    `${ripeLevel ? `<b>${WORD[ripeLevel]}</b>` : none}${mr}${short}${tag}</span>` +
    "</div>";
}

// ------------------------------------------------------------------ gate card

/**
 * The "Your call: dig deeper?" card. The primary reply follows the server's
 * recommendation (wrap when ripeness is low or ind.recommend is "wrap"); the tag reads
 * "Optional" when ripeness is Medium, else "Recommended". The recommendation sentence
 * is keyed by ripeness (spec 5.4) and is left out when ripeness is not reported or when
 * it would contradict the primary reply. `cost` is the stage's plan text; `could` is
 * what digging could change for confidence; `id` keeps the heading id unique when a
 * thread holds more than one gate.
 */
export function gateCard(ind, { cost, could, id = "gate" } = {}) {
  const n = norm(ind);
  const lvl = n.ripe.level;
  const rec = lvl === "low" || n.recommend === "wrap" ? "wrap" : "dig";
  const tagText = lvl === "medium" ? "Optional" : "Recommended";
  const agrees = lvl === "medium" || (lvl === "low" && rec === "wrap") || (lvl === "high" && rec === "dig");
  const why = lvl && agrees ? `<p class="why-rec">${REC_COPY[lvl]}</p>` : "";

  const reply = (decision, label) => {
    const primary = decision === rec;
    return `<button type="button" class="reply${primary ? " pri" : ""}" data-decision="${decision}">${label}` +
      `${primary ? ` <span class="rec">${tagText}</span>` : ""}</button>`;
  };

  const title = `${esc(id)}-title`;
  return `<section class="gate" aria-labelledby="${title}"><h3 id="${title}">Your call: dig deeper?</h3>${why}` +
    '<div class="replies" role="group" aria-label="Choose what happens next">' +
    `${reply("dig", "Yes, dig deeper")}${reply("wrap", "No, wrap up now")}${reply("custom", "Look at something specific…")}</div>` +
    `<p class="cost">${esc(text(cost) ?? DEFAULT_COST)}</p>` +
    `<div class="gate-ind">${ripenessCard(n, "gate")}${confidenceCard(n, "gate", { extra: could })}</div></section>`;
}
