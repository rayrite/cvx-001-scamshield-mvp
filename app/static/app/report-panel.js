// The live report: Summary · Evidence · Sources tabs (spec 3, 4.4, 9). The Report view shows
// it as the 400 px panel (aside#report); a phone or a tablet in Report view shows the same
// report in the bottom sheet. Either way it is rendered from the data, never copied, so no
// id is ever duplicated (each host gets its own id prefix).
//
// data = {phase, ind, gateInd, sections, sources, full?, tab?, idPrefix?}
//   phase      "checking" | "gate" | "final" (default: "final" when ind.final, else "checking")
//   ind        the spec 5.1 indicators object (or null: nothing reported yet)
//   gateInd    the indicators at the user's last call (final only: "Was Medium at your call")
//   sections   {against, for, todo, sources, rest}. Final: the report. Before that: what the
//              checks found so far (against / for items only)
//   sources    fallback pills [{n?, title, url}] for when sections.sources is empty
//   full       trusted HTML of the report text no section claimed ("Full report"); the caller
//              builds it because it needs the sanitizer
//   tab        select this tab ("summary" | "evidence" | "sources")
//   idPrefix   "rp" for the panel, "sheet" for the sheet
//
// Before the answer the panel is provisional: every card says SO FAR, the verdict says
// PRELIMINARY, and findings are listed without a "for" card that would claim we finished
// looking.

import { esc, icon, verdictGlyph, BANDS, STILL_FORMING } from "./glyphs.js";
import { indicatorCards, SEPARATE_NOTE } from "./indicators-view.js";
import { citeChips, evidenceCards, sourcePills, todoList } from "./sections-view.js";

export const TABS = [["summary", "Summary"], ["evidence", "Evidence"], ["sources", "Sources"]];
const PHASES = ["checking", "gate", "final"];
const FOUND_ON_SUMMARY = 3;

const EMPTY =
  `<div class="rp-empty"><div><div class="big">${icon("panel")}</div><b>Your report builds here</b>` +
  "<p>As we check, findings, the verdict and every source collect in this panel, ready to save or share.</p></div></div>";

// ------------------------------------------------------------------ markup (pure)

const strings = (list) => (Array.isArray(list) ? list.filter((s) => typeof s === "string" && s.trim()) : []);

function phaseOf(data) {
  return PHASES.includes(data.phase) ? data.phase : data.ind?.final === true ? "final" : "checking";
}

const bandOf = (ind) => (Object.hasOwn(BANDS, ind?.verdict?.band) ? ind.verdict.band : null);

/** The verdict at a glance: the band's shape and plain words. PRELIMINARY until the answer. */
function miniVerdict(ind, phase) {
  const band = bandOf(ind);
  const label = band ? BANDS[band].label : phase === "final" ? "Not reported" : STILL_FORMING;
  const tag = phase === "final" ? "" : '<span class="mono">PRELIMINARY</span>';
  return `<div class="mini-v" data-band="${band ?? "none"}">${verdictGlyph(band, "gl", { decorative: true })}` +
    `<div>${tag}<b>${esc(label)}</b></div></div>`;
}

/**
 * What the checks found so far: the "against" items with a warning triangle, the "for" items
 * with a check, each with its word for screen readers. A citation number links to its pill
 * only when the same data carries the source list; otherwise it is left out rather than
 * pointed at the wrong pill.
 */
function foundSoFar(sections, { limit = Infinity, prefix } = {}) {
  const linked = Array.isArray(sections?.sources) && sections.sources.length > 0;
  const row = (kind, ico, word, text) => {
    const html = linked ? citeChips(text, { prefix }) : citeChips(text).replace(/<a class="cite"[^>]*>\d+<\/a>/g, "");
    return `<div class="find ${kind}">${icon(ico, "", "gl")}<span><span class="sr">${word}: </span>${html}</span></div>`;
  };
  return [
    ...strings(sections?.against).map((t) => row("against", "warn", "Counts against it", t)),
    ...strings(sections?.for).map((t) => row("for", "done", "Counts for it", t)),
  ].slice(0, limit);
}

const looking = (note) =>
  `<p class="none">${note}</p><div aria-hidden="true"><div class="sk shimmer" style="width:92%"></div>` +
  '<div class="sk shimmer" style="width:70%"></div></div>';

const heading = (text, first = false) => `<h4${first ? ' class="first"' : ""}>${text}</h4>`;

const srcPrefix = (data) => `${data.idPrefix ?? "rp"}-src`;
const NOTHING_YET = "Nothing yet. Findings appear here as we check.";

function summaryTab(data, phase) {
  const { ind, gateInd, sections } = data;
  const prefix = srcPrefix(data);
  const todo = todoList(sections, { prefix });
  if (phase === "final") {
    return miniVerdict(ind, phase) + heading("Indicators") +
      indicatorCards(ind, { phase, gateInd, narrow: true }) + `<p class="why3">${SEPARATE_NOTE}</p>` + todo;
  }
  const found = foundSoFar(sections, { limit: FOUND_ON_SUMMARY, prefix }).join("");
  const body = heading("Indicators so far", phase === "checking") + indicatorCards(ind, { phase, narrow: true }) +
    heading("Found so far") + (found || looking(NOTHING_YET)) + todo;
  if (phase === "checking") return body;
  return miniVerdict(ind, phase) + body + heading("Waiting on you") +
    '<p class="none">Choose “Yes, dig deeper” or “No, wrap up now” in the chat to finish the report.</p>';
}

function evidenceTab(data, phase) {
  const { sections, full } = data;
  const prefix = srcPrefix(data);
  if (phase !== "final") {
    const found = foundSoFar(sections, { prefix }).join("");
    return heading("Found so far", true) + (found || looking(NOTHING_YET));
  }
  return evidenceCards(sections, { narrow: true, prefix }) + (full ?? "") ||
    '<p class="none">This report lists no evidence items.</p>';
}

function sourcesTab(data, phase) {
  const prefix = srcPrefix(data);
  let pills = sourcePills(data.sections, { prefix });
  if (!pills && Array.isArray(data.sources) && data.sources.length) pills = sourcePills({ sources: data.sources }, { prefix });
  const none = phase === "final" ? "This report lists no sources." : "Nothing yet. Sources appear here as we read them.";
  return heading(phase === "final" ? "Sources" : "Sources so far", true) +
    (pills || `<p class="none">${none}</p>`);
}

/** The three tab bodies as HTML strings: {summary, evidence, sources}. */
export function panelParts(data = {}) {
  const phase = phaseOf(data);
  return {
    summary: summaryTab(data, phase),
    evidence: evidenceTab(data, phase),
    sources: sourcesTab(data, phase),
  };
}

// ------------------------------------------------------------------ helpers for the flows

/** True while the panel is on screen (Report view at 1100 px or wider): the thread then keeps the verdict and row only. */
export const panelShown = () => document.documentElement.dataset.layout === "report";

/** What the thread says in place of the cards and evidence when the panel shows them. */
export const PANEL_POINTER = "The reasons behind each indicator, the full evidence and the sources are in the report on the right.";

/** The phone's "View full report" button (spec 9). CSS shows it under 768 px only. */
export const sheetButton = () =>
  `<button type="button" class="sheet-btn" data-act="report-sheet">${icon("panel")}View full report</button>`;

// ------------------------------------------------------------------ DOM

const hosts = new WeakMap();      // host element -> {prefix, tab, parts}
const wired = new WeakSet();

function build(el, prefix) {
  const tabs = TABS.map(([name, label], i) =>
    `<button type="button" role="tab" class="tab" id="${prefix}-tab-${name}" data-tab="${name}" ` +
    `aria-selected="${i === 0}" aria-controls="${prefix}-panel-${name}" tabindex="${i === 0 ? 0 : -1}">${label}</button>`).join("");
  const panels = TABS.map(([name], i) =>
    `<div role="tabpanel" class="rp-panel" id="${prefix}-panel-${name}" data-tab="${name}" ` +
    `aria-labelledby="${prefix}-tab-${name}" tabindex="0"${i === 0 ? "" : " hidden"}></div>`).join("");
  el.classList.add("rp-host");
  el.innerHTML = `<div class="rp-view"><div class="tabs" role="tablist" aria-label="Report sections">${tabs}</div>` +
    `<div class="rp-panels">${panels}</div></div>`;
}

function select(el, name, { focus = false } = {}) {
  const st = hosts.get(el);
  if (!st || !TABS.some(([n]) => n === name)) return;
  st.tab = name;
  for (const t of el.querySelectorAll('[role="tab"]')) {
    const on = t.dataset.tab === name;
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
    if (on && focus) t.focus();
  }
  for (const p of el.querySelectorAll('[role="tabpanel"]')) p.hidden = p.dataset.tab !== name;
}

function wire(el) {
  if (wired.has(el)) return;
  wired.add(el);
  el.addEventListener("click", (e) => {
    const tab = e.target.closest('[role="tab"]');
    if (tab) {
      select(el, tab.dataset.tab);
      return;
    }
    // a citation chip jumps to its source pill, which lives on another tab
    const cite = e.target.closest("a.cite");
    if (!cite) return;
    e.preventDefault();
    select(el, "sources");
    const pill = document.getElementById(cite.getAttribute("href").slice(1));
    if (!pill || !el.contains(pill)) return;
    for (const p of el.querySelectorAll(".src[data-hit]")) p.removeAttribute("data-hit");
    pill.setAttribute("data-hit", "");
    pill.scrollIntoView({ block: "nearest" });
  });
  el.addEventListener("keydown", (e) => {
    const tab = e.target.closest('[role="tab"]');
    if (!tab) return;
    const names = TABS.map(([n]) => n);
    const at = names.indexOf(tab.dataset.tab);
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    let next;
    if (step) next = names[(at + step + names.length) % names.length];
    else if (e.key === "Home") next = names[0];
    else if (e.key === "End") next = names[names.length - 1];
    else return;
    e.preventDefault();
    select(el, next, { focus: true });
  });
}

/**
 * Render the report into `el` (the panel body or the sheet body). The tabs are built once;
 * after that only a tab body whose markup changed is touched, so the selected tab, its focus
 * and the scroll position survive the check's every poll.
 */
export function renderPanel(el, data = {}) {
  const prefix = data.idPrefix ?? "rp";
  let st = hosts.get(el);
  if (!st || st.prefix !== prefix) {
    build(el, prefix);
    st = { prefix, tab: "summary", parts: {} };
    hosts.set(el, st);
  }
  wire(el);
  const parts = panelParts(data);
  for (const [name] of TABS) {
    if (st.parts[name] === parts[name]) continue;
    st.parts[name] = parts[name];
    el.querySelector(`[role="tabpanel"][data-tab="${name}"]`).innerHTML = parts[name];
  }
  if (data.tab) select(el, data.tab);
}

/** Back to the empty state ("Your report builds here"), for the next conversation. */
export function clearPanel(el) {
  hosts.delete(el);
  el.classList.remove("rp-host");
  el.innerHTML = EMPTY;
}
