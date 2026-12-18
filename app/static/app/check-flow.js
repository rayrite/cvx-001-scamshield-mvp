// The staged check as a conversation (spec 4.2-4.5, 6.3-6.5).
//
// The thread is derived from the job every time it changes: the user's message, one
// assistant message per gate the check reached (collapsed tracker, leaning line, gate
// card) with the user's reply after it, then the live tracker, the answer or an error.
// Each piece is a keyed segment of ctx.thread; only segments whose markup changed are
// touched, and the live tracker is patched part by part, so its `role=status` line
// stays the same node and the log does not re-announce the whole conversation.
//
// Report view (spec 4.4): while the report panel is on screen the answer keeps the verdict
// block and the compact row; the cards, evidence, to-do and sources are in the panel, which
// every render feeds through ctx.shell.setReport().
//
// ctx = {thread: #thread-col, shell, composer, startChat?, quick?}. One check is open at a
// time; leaving it (leaveCheck) stops polling and makes every pending callback a no-op.
// `startChat({mode, text})` opens a chat from a follow-up chip; chat-flow.js reuses the
// message markup and the segment reconciler exported below.

import * as api from "./api.js";
import { FOLLOW_UPS, messageActions, plainText } from "./actions.js";
import { esc, icon, verdictGlyph, BANDS } from "./glyphs.js";
import { compactRow, gateCard, indicatorCards, RIPE_COPY, SEPARATE_NOTE } from "./indicators-view.js";
import { PANEL_POINTER, panelShown, sheetButton } from "./report-panel.js";
import { citeChips, evidenceCards, NONE_AGAINST, NONE_FOR, sourcePills, todoList } from "./sections-view.js";

const POLL_MS = 2000;
const BACKOFF_MAX_MS = 15000;      // a failed poll retries after 2 s, 4 s, 8 s, then every 15 s
const TICK_MS = 1000;
const ACTIVE = new Set(["queued", "running"]);

// spec 6.4, verbatim
const RIGHT_NOW = {
  intake: "Reading your screenshot and message.",
  smoke: "Quick scan for known scam signs.",
  triage: "Sweeping complaint sites, reviews and public records.",
  verify: "Following up the most promising leads.",
  document: "Writing up the evidence.",
  consolidate: "Putting your final answer together.",
};
const STEP = {
  intake: "Read your message",
  intakeImages: "Read your screenshot",
  smoke: "Quick scan for known scam signs",
  triage: "Check complaint sites, reviews and public records",
  verify: "Follow up the most promising leads",
  document: "Write up the evidence",
  consolidate: "Put your final answer together",
};
const REPLY = { dig: "Yes, dig deeper", wrap: "No, wrap up now", custom: "Look at something specific…" };
const NO_STOP = "Stopping is available at the next checkpoint";
const ASK_PLACEHOLDER = "What should we look at?";
const THREAD_PLACEHOLDER = "Ask a follow-up…";
const IMAGE_ONLY_TEXT = "Please check the attached screenshot.";   // what the server is sent
const RECONNECTING = "Reconnecting…";
const GONE = "We can't find this check any more.";
const COULD = {
  low: "Digging deeper is unlikely to change anything.",
  medium: "Digging deeper might firm this up.",
  high: "Digging deeper could change or firm up the answer.",
};

const PHONE = globalThis.matchMedia?.("(max-width: 767.98px)");
// Below 1100 px the sidebar column of Classic leaves under 840 px for the pinned row.
const NARROW_WITH_SIDEBAR = globalThis.matchMedia?.("(max-width: 1099.98px)");

/** Whether the pinned row takes its compact form: on a phone, or beside the sidebar on a narrow screen. */
export function pinCompact() {
  const beside = document.documentElement.dataset.layout !== "focus" && Boolean(NARROW_WITH_SIDEBAR?.matches);
  return Boolean(PHONE?.matches) || beside;
}
/** Calls `fn` when the width crosses a point where `pinCompact` can change. */
export function onPinWidthChange(fn) {
  for (const q of [PHONE, NARROW_WITH_SIDEBAR]) q?.addEventListener?.("change", fn);
}

let session = null;

// ------------------------------------------------------------------ job helpers

/** The gates a job reached: its verdict_history entries that are not the final report's
 * (the server-set `indicators.final`; the model-written label only for entries without indicators). */
const isFinalEntry = (v) => (v?.indicators && typeof v.indicators.final === "boolean" ? v.indicators.final : v?.label === "final");
const gatesOf = (job) => (job?.verdict_history ?? []).filter((v) => v && !isFinalEntry(v));
const logOf = (job) => (Array.isArray(job?.stage_log) ? job.stage_log : []);
const isResearch = (e) => !["consolidate", "cap"].includes(e?.stage);

/** The stage-log entry that closed each gate, with its index in the log. */
function closersOf(job, count) {
  const log = logOf(job);
  const out = [];
  log.forEach((entry, index) => {
    if (["triage", "verify", "document"].includes(entry.stage)) out.push({ entry, index });
  });
  if (count > out.length) {
    // a snap: the smoke test closed the first gate
    const index = log.findIndex((e) => e.stage === "smoke");
    if (index >= 0) out.unshift({ entry: log[index], index });
  }
  return out;
}

/** What the UI should show: a gate whose decision is on its way counts as running. */
function effective(s) {
  const job = s.job;
  if (!job) return { status: "queued", stage: "intake" };
  let { status, stage } = job;
  const n = gatesOf(job).length;
  if (status === "awaiting_gate" && (!job.gate || (s.pending && s.pending.count === n))) {
    status = "running";
    stage = s.pending?.stage ?? stage;
  }
  return { status, stage };
}

function inputOf(s) {
  const fromJob = s.job?.input ?? {};
  return {
    text: fromJob.text ?? s.input?.text ?? "",
    // what the user typed: an image-only check was sent IMAGE_ONLY_TEXT but shows no text
    shown: (fromJob.text ?? s.input?.text ?? "") === IMAGE_ONLY_TEXT ? "" : fromJob.text ?? s.input?.text ?? "",
    images: s.input?.images ?? [],
    imageCount: fromJob.image_count ?? s.input?.images?.length ?? 0,
    worry: fromJob.worry ?? s.input?.worry ?? "legitimacy",
  };
}

/** A short subject for the tracker header and the page title: a domain if there is one. */
function shortSubject(text) {
  const t = String(text ?? "").trim();
  const domain = /\b((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,})\b/i.exec(t);
  if (domain) return domain[1];
  if (!t) return "your screenshot";
  return t.length > 48 ? `${t.slice(0, 47).trimEnd()}…` : t;
}

const mss = (sec) => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const since = (from, to = Date.now()) => {
  const t0 = Date.parse(from);
  const t1 = typeof to === "number" ? to : Date.parse(to);
  return Number.isFinite(t0) && Number.isFinite(t1) ? (t1 - t0) / 1000 : 0;
};

/** The steps of one round (spec 4.2), as [stage, label, asksFirst]. */
function stepsFor(round, stage, imageCount) {
  if (stage === "document") return [["document", STEP.document], ["consolidate", STEP.consolidate, true]];
  if (stage === "verify" && round > 0) return [["verify", STEP.verify], ["consolidate", STEP.consolidate, true]];
  if (stage === "consolidate" && round > 0) return [["consolidate", STEP.consolidate]];
  return [
    ["intake", imageCount ? STEP.intakeImages : STEP.intake],
    ["smoke", STEP.smoke],
    ["triage", STEP.triage],
    ["verify", STEP.verify, true],
  ];
}

/** The step list: before `at` Done, `at` Working…, after it Next or Asks you first. */
function stepList(steps, at, { cls = "steps", hidden = false, running = true } = {}) {
  const items = steps.map(([, label, asks], i) => {
    let st;
    let state;
    let word;
    if (i < at) [st, state, word] = [icon("done", "", "dot-s"), "d", "Done"];
    else if (i === at && running) [st, state, word] = [icon("run", "", "dot-s"), "run", "Working…"];
    else [st, state, word] = [icon("queued", "", "dot-s"), "q", asks ? "Asks you first" : "Next"];
    return `<li class="${state}"><span class="si">${st}</span>${esc(label)}<span class="st">${word}</span></li>`;
  });
  return `<ol class="${cls}"${hidden ? " hidden" : ""}>${items.join("")}</ol>`;
}

/** The reply the user gave at gate `i`: remembered from this session, else inferred. */
function decisionAt(s, i, closers, eff) {
  if (s.decisions.has(i)) return s.decisions.get(i);
  const log = logOf(s.job);
  const closer = closers[i];
  const next = closer ? log[closer.index + 1] : null;
  if (next) {
    if (next.stage === "document" || next.stage === "cap") return REPLY.dig;
    if (next.stage === "verify") return /redirect/i.test(next.stage_label ?? "") ? REPLY.custom : REPLY.dig;
    if (next.stage === "consolidate") return REPLY.wrap;
  }
  if (eff.status === "done" || eff.stage === "consolidate") return REPLY.wrap;
  if (ACTIVE.has(eff.status)) return eff.stage === "document" || eff.stage === "verify" ? REPLY.dig : null;
  return null;
}

// ------------------------------------------------------------------ markup

export const asst = (inner, cls = "") =>
  `<div class="msg asst${cls}"><div class="a-av">${icon("shield")}</div>` +
  `<div class="a-body"><div class="a-name">ScamShield</div>${inner}</div></div>`;

/** The user's bubble: screenshots, an optional quoted context (a follow-up chat), the text. */
export function userMsg(text, { images = [], imageCount = 0, quote = null } = {}) {
  let att = "";
  if (images.length) {
    att = `<div class="u-imgs">${images.map((src, i) => `<img src="${esc(src)}" alt="Screenshot ${i + 1}">`).join("")}</div>`;
  } else if (imageCount) {
    att = `<div class="attach">${icon("clip")}<span>${imageCount === 1 ? "1 screenshot" : `${imageCount} screenshots`}</span></div>`;
  }
  const q = quote ? `<blockquote class="u-quote">${esc(quote)}</blockquote>` : "";
  return `<div class="msg user"><div class="u-bub">${att}${q}${esc(text)}</div></div>`;
}

function trackerMsg(s, eff, round) {
  const input = inputOf(s);
  const steps = stepsFor(round, eff.stage, input.imageCount);
  const at = eff.status === "queued" ? 0 : Math.max(0, steps.findIndex(([stage]) => stage === eff.stage));
  const from = s.job?.created ?? s.startedAt;
  const ind = round > 0 ? s.job?.indicators ?? null : null;
  return asst(
    '<section class="tracker" aria-label="Check progress">' +
    `<div class="tr-hd">${icon("clock")}<b>Checking ${esc(shortSubject(input.shown))}</b>` +
    `<span class="mono" data-elapsed="${esc(from)}" aria-hidden="true"></span></div>` +
    `<div class="now" role="status" aria-live="polite" data-part="now"><span class="si">${icon("run", "", "dot-s")}</span>` +
    `<p><b>Right now:</b> ${RIGHT_NOW[eff.stage] ?? RIGHT_NOW.intake}<br>` +
    "<small>We’ll pause and ask before any longer search.</small></p></div>" +
    `<div data-part="steps">${stepList(steps, at)}</div>` +
    '<div class="tr-ind" data-part="sofar"><div class="cap">So far — these will change as we check</div>' +
    `${compactRow(ind, { phase: "checking", compact: false })}</div></section>`);
}

const FINDINGS_MAX = 3;
const KIND_OF = { [REPLY.dig]: "dig", [REPLY.wrap]: "wrap" };

/**
 * Up to three plain findings for gate `i` (spec 4.3, ruling R16): the closing stage's
 * against + for items from the server's `gate_sections`. They exist only while the job
 * waits at that gate, so they are remembered for when it becomes a past gate.
 */
function findingsAt(s, i, open) {
  if (open && s.job?.gate_sections) {
    const gs = s.job.gate_sections;
    const pick = (k) => (Array.isArray(gs[k]) ? gs[k].filter((x) => typeof x === "string" && x.trim()) : []);
    s.findings.set(i, [...pick("against"), ...pick("for")].slice(0, FINDINGS_MAX));
    s.gateSecs.set(i, { against: pick("against"), for: pick("for") });
  }
  return s.findings.get(i) ?? [];
}

function gateMsg(s, i, entry, closer, open, reply) {
  const input = inputOf(s);
  const ind = entry?.indicators ?? null;
  const stage = closer?.entry?.stage ?? "smoke";
  const steps = stepsFor(i, stage, input.imageCount);
  const doneIdx = Math.max(0, steps.findIndex(([st]) => st === stage));
  const snap = stage === "smoke";
  const pass = i === 0 ? "First pass done" : `Pass ${i + 1} done`;
  const took = closer?.entry?.ts && s.job?.created ? `<span class="mono">${mss(since(s.job.created, closer.entry.ts))}</span>` : "";
  const band = ind?.verdict?.band;
  const lean = band && BANDS[band] ? BANDS[band].label : "still forming";
  const ripe = ind?.ripeness?.level;

  let card = gateCard(ind, { could: COULD[ripe], id: `gate-${s.jobId ?? "new"}-${i}` });
  if (open) {
    card = card.replace('<section class="gate"', '<section class="gate" data-open=""');
  } else {
    // a past gate: full-contrast text, an "Answered" tag and the chosen reply marked
    const chosen = reply ? KIND_OF[reply] ?? "custom" : null;
    card = card.replace('<section class="gate"', '<section class="gate past"')
      .replace("Your call: dig deeper?</h3>", 'Your call: dig deeper? <span class="answered">Answered</span></h3>')
      .replaceAll('class="reply pri"', 'class="reply"')
      .replaceAll('<button type="button" class="reply', '<button type="button" disabled class="reply');
    if (chosen) {
      card = card.replace(`class="reply" data-decision="${chosen}">`,
        `class="reply chosen" data-decision="${chosen}">${icon("done")}<span class="sr">Your choice: </span>`);
    }
  }
  const found = findingsAt(s, i, open);
  const findings = found.length
    ? `<p>Here's what stands out so far:</p><ul class="early">${found.map((f) => `<li>${citeChips(f, { prefix: `src-${s.jobId}` })}</li>`).join("")}</ul>`
    : "";

  return asst(
    `<button type="button" class="tr-min" aria-expanded="false" data-toggle>${icon("done", "", "dot-s")}` +
    `<span>${pass} — ${doneIdx + 1} of ${steps.length} steps${snap ? " · stopped early on a decisive sign" : ""}</span>` +
    `${took}${icon("chev")}</button>` +
    stepList(steps, doneIdx + 1, { cls: "steps tr-list", hidden: true, running: false }) +
    `<div class="a-text">${findings}<p class="lean"${band ? ` data-band="${band}"` : ""}>${verdictGlyph(band ?? null, "dot-s", { decorative: true })}` +
    `<b>Leaning: ${esc(lean)}</b> <span class="k">· not final yet</span></p></div>` +
    card);
}

function uniqueSources(job) {
  const seen = new Map();
  for (const e of logOf(job)) {
    for (const src of Array.isArray(e.sources) ? e.sources : []) {
      const key = src?.link || src?.title;
      if (key && !seen.has(key)) seen.set(key, src);
    }
  }
  return [...seen.values()];
}

/** The source pills built from what the stages read, for a report with no source list of its own. */
function stageSources(job) {
  return uniqueSources(job).map((src, i) => ({ n: i + 1, title: src.title || src.media || null, url: src.link || null }));
}

function snapshotDate(job) {
  const when = new Date(job.updated ?? Date.now());
  return Number.isNaN(when.getTime()) ? "" : when.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function answerMsg(s, { panel = false } = {}) {
  const job = s.job;
  const ind = job.indicators ?? null;
  const sections = job.sections ?? {};
  const research = logOf(job).filter(isResearch);
  const sources = uniqueSources(job);
  const band = ind?.verdict?.band && BANDS[ind.verdict.band] ? ind.verdict.band : null;
  const label = band ? BANDS[band].label : "Not reported";
  const id = `answer-${job.id ?? s.jobId}`;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const took = job.created && job.updated ? `<span class="mono">${mss(since(job.created, job.updated))}</span>` : "";

  const done = research.map((e) => [e.stage, STEP[e.stage] ?? e.stage_label ?? e.stage]);
  const verdict =
    `<div class="v-card" id="${esc(id)}" tabindex="-1" aria-labelledby="${esc(id)}-h"${band ? ` data-band="${band}"` : ""}>` +
    `<div class="v-top">${verdictGlyph(band, "gl", { decorative: true })}<div><div class="k">What we found</div>` +
    `<h3 id="${esc(id)}-h" class="disp">${esc(label)}</h3></div></div>` +
    (panel
      ? `<div class="v-row">${compactRow(ind, { phase: "final" })}</div>`
      : `${indicatorCards(ind, { phase: "final", gateInd: job.gate_indicators ?? null })}<p class="why3">${SEPARATE_NOTE}</p>`) +
    "</div>";

  let pills = sourcePills(sections, { prefix: `src-${job.id ?? s.jobId}` });
  if (!pills && sources.length) pills = sourcePills({ sources: stageSources(job) }, { prefix: `src-${job.id ?? s.jobId}` });
  const date = snapshotDate(job);

  // the panel shows the reasons, evidence and sources; the sheet button is for phones
  const body = panel
    ? `<div class="a-text"><p>${PANEL_POINTER}</p></div>`
    : evidenceCards(sections, { prefix: `src-${job.id ?? s.jobId}` }) +
      todoList(sections, { prefix: `src-${job.id ?? s.jobId}` }) +
      pills + fullReport(sections) + sheetButton();

  return asst(
    `<button type="button" class="tr-min" aria-expanded="false" data-toggle>${icon("done", "", "dot-s")}` +
    `<span>Checked ${plural(research.length, "thing", "things")} · ${plural(sources.length, "source", "sources")} read</span>` +
    `${took}${icon("chev")}</button>` +
    stepList(done, done.length, { cls: "steps tr-list", hidden: true }) +
    verdict + body +
    `<p class="caveat">${icon("lock")} This is a snapshot of public evidence on ${esc(date)}, not a guarantee.</p>` +
    '<div class="act-slot" data-slot="answer"></div>',
    " answer");
}

/**
 * What no section claimed, as sanitized markdown under "Full report" (spec 4.4): open when
 * the report had no section items at all. Model markdown is rendered only when it can be
 * sanitized (md() needs marked and DOMPurify, which load async from the CDN); until then it
 * is shown as escaped text, and the flows draw again once the page has loaded them.
 * Links open in a new tab.
 */
export function fullReport(sections) {
  const hasItems = ["against", "for", "todo", "sources"].some((k) => Array.isArray(sections?.[k]) && sections[k].length);
  const rest = typeof sections?.rest === "string" ? sections.rest.trim() : "";
  if (!rest) return "";
  const canRender = typeof globalThis.md === "function" && globalThis.marked && globalThis.DOMPurify;
  return `<details class="full"${hasItems ? "" : " open"}><summary>Full report</summary>` +
    `<div class="a-text">${canRender ? newTabLinks(globalThis.md(rest)) : `<pre>${esc(rest)}</pre>`}</div></details>`;
}

/** Sanitized markup with every link opening in a new tab, without access to this page. */
function newTabLinks(html) {
  const t = document.createElement("template");
  t.innerHTML = html;
  for (const a of t.content.querySelectorAll("a[href]")) {
    a.target = "_blank";
    a.rel = "noopener noreferrer";
  }
  return t.innerHTML;
}

/** What the checks found so far, from every gate reached: the report panel's "Found so far". */
function foundSections(s) {
  const against = [];
  const pro = [];
  for (const [, sec] of [...s.gateSecs].sort((a, b) => a[0] - b[0])) {
    for (const t of sec.against) if (!against.includes(t)) against.push(t);
    for (const t of sec.for) if (!pro.includes(t)) pro.push(t);
  }
  return { against, for: pro, todo: [], sources: [], rest: "" };
}

/** The report panel's data (report-panel.js) for the check as it stands, or null when there is nothing to report. */
function reportData(s, eff) {
  if (eff.status === "error" || eff.status === "stopped") return null;
  const job = s.job ?? {};
  const ind = job.indicators ?? null;
  if (eff.status === "done") {
    const sections = job.sections ?? null;
    return { phase: "final", ind, gateInd: job.gate_indicators ?? null, sections, sources: stageSources(job), full: fullReport(sections ?? {}) };
  }
  return {
    phase: eff.status === "awaiting_gate" ? "gate" : "checking",
    ind, sections: foundSections(s), sources: stageSources(job),
  };
}

const cap = (lvl) => (lvl ? lvl[0].toUpperCase() + lvl.slice(1) : "Not reported");

/**
 * The answer as plain text, for Copy and Read aloud: the verdict, the two other
 * indicators, each evidence list, what to do, and (unless it is to be spoken) the sources.
 */
function answerText(job, { speech = false } = {}) {
  const ind = job.indicators ?? null;
  const sec = job.sections ?? {};
  const band = ind?.verdict?.band && BANDS[ind.verdict.band] ? ind.verdict.band : null;
  const ripe = ind?.ripeness?.level;
  const md = (x) => plainText(x, { urls: !speech });
  const rowsOf = (entries) => (Array.isArray(entries) ? entries : []).filter((e) => typeof e === "string" && e.trim());
  const list = (title, entries, { numbered = false, none = null } = {}) => {
    const rows = rowsOf(entries);
    if (!rows.length) return none ? [`${title}\n${none}`] : [];
    return [`${title}\n${rows.map((e, i) => `${numbered ? `${i + 1}.` : "-"} ${md(e)}`).join("\n")}`];
  };
  // like the cards, a side with nothing says so as long as the other side has something
  const evidence = rowsOf(sec.against).length || rowsOf(sec.for).length;
  const parts = [
    band ? BANDS[band].label : "Not reported",
    `How sure we are: ${cap(ind?.confidence?.level)}. Worth digging more? ${ripe ? RIPE_COPY[ripe].say : "Not reported"}.`,
    ...list("What counts against it", sec.against, { none: evidence ? NONE_AGAINST : null }),
    ...list("What counts for it", sec.for, { none: evidence ? NONE_FOR : null }),
    ...list("What to do now", sec.todo, { numbered: true }),
  ];
  const srcs = (Array.isArray(sec.sources) ? sec.sources : []).filter((x) => x && typeof x === "object");
  if (!speech && srcs.length) {
    parts.push(`Sources\n${srcs.map((x, i) => `${x.n ?? i + 1}. ${x.title || x.url || "Source"}${x.url ? ` (${x.url})` : ""}`).join("\n")}`);
  }
  if (!parts.some((p) => p.startsWith("What "))) parts.push(md(sec.rest ?? ""));
  parts.push(`This is a snapshot of public evidence on ${snapshotDate(job)}, not a guarantee.`);
  return parts.filter(Boolean).join("\n\n");
}

/** The earlier verdict, quoted as the first lines of a follow-up chat (spec 4.4). */
function verdictQuote(s) {
  const ind = s.job.indicators ?? null;
  const band = ind?.verdict?.band && BANDS[ind.verdict.band] ? ind.verdict.band : null;
  const subject = shortSubject(inputOf(s).shown).replace(/\s+/g, " ");
  return `> Earlier check of "${subject}": ${band ? BANDS[band].label : "Not reported"}. ` +
    `How sure: ${cap(ind?.confidence?.level)} · Dig more: ${cap(ind?.ripeness?.level)}.`;
}

/** Message actions and follow-up chips under the answer (once; a re-render keeps them). */
function mountActions(s) {
  if (!s.alive || s.job?.status !== "done") return;
  const slot = s.ctx.thread.querySelector('[data-slot="answer"]');
  if (!slot || slot.dataset.mounted) return;
  const id = s.job.id ?? s.jobId;
  const canChat = typeof s.ctx.startChat === "function" && s.ctx.quick !== false;
  messageActions(slot, {
    id,
    text: answerText(s.job),
    spoken: answerText(s.job, { speech: true }),
    reportUrl: `/api/jobs/${encodeURIComponent(id)}/report`,
    title: `ScamShield check: ${shortSubject(inputOf(s).shown)}`,
    followUps: canChat ? FOLLOW_UPS.check : [],
    onFollowUp: (label) => s.ctx.startChat({ mode: "quick:scamshield", text: `${verdictQuote(s)}\n\n${label}` }),
  });
}

function errorMsg(message, { retry = true } = {}) {
  return asst(
    `<div class="a-text err"><p>Something went wrong on our side: ${esc(message || "unknown error")}</p>` +
    `${retry ? '<button type="button" class="reply" data-act="retry">Try again</button>' : ""}</div>`);
}

/** A deep link to a check the server no longer has (404): only a new check helps. */
function goneMsg() {
  return asst(`<div class="a-text err"><p>${GONE}</p><button type="button" class="reply" data-act="new">New check</button></div>`);
}

/** Whether "Try again" can resend what the user sent: typed here, or a text-only stored check. */
function inputKnown(s) {
  if (s.input) return Boolean(s.input.text || s.input.images?.length);
  const fromJob = s.job?.input;
  return Boolean(fromJob?.text) && !fromJob.image_count;
}

// ------------------------------------------------------------------ rendering

function toEl(html, key) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  const el = t.content.firstElementChild;
  el.dataset.seg = key;
  return el;
}

/** Replace `el` with `next`, or, when both have the same parts, only the parts that changed. */
function patch(el, next) {
  const parts = [...el.querySelectorAll("[data-part]")];
  const nextParts = [...next.querySelectorAll("[data-part]")];
  const same = parts.length && parts.length === nextParts.length &&
    parts.every((p, i) => p.dataset.part === nextParts[i].dataset.part);
  if (!same) {
    el.replaceWith(next);
    return next;
  }
  parts.forEach((p, i) => {
    if (p.innerHTML !== nextParts[i].innerHTML) p.innerHTML = nextParts[i].innerHTML;
  });
  return el;
}

/** Bring ctx.thread in line with `segs` ([key, html] in order); returns the first new segment. */
export function reconcile(s, segs) {
  const col = s.ctx.thread;
  const keys = new Set(segs.map(([k]) => k));
  for (const el of [...col.children]) {
    if (!keys.has(el.dataset.seg)) {
      el.remove();
      s.html.delete(el.dataset.seg);
    }
  }
  let prev = null;
  let added = null;
  for (const [key, html] of segs) {
    let el = [...col.children].find((c) => c.dataset.seg === key);
    if (!el) {
      el = toEl(html, key);
      if (prev) prev.after(el);
      else col.prepend(el);
      added ??= el;
    } else if (s.html.get(key) !== html) {
      el = patch(el, toEl(html, key));
    }
    s.html.set(key, html);
    prev = el;
  }
  return added;
}

/** The elapsed clock ticks only while a stage runs. */
function syncTicker(s, eff) {
  if (ACTIVE.has(eff.status)) {
    s.ticker ??= setInterval(() => s.alive && tick(s), TICK_MS);
  } else if (s.ticker) {
    clearInterval(s.ticker);
    s.ticker = null;
  }
}

function tick(s) {
  for (const el of s.ctx.thread.querySelectorAll("[data-elapsed]")) {
    el.textContent = `${mss(since(el.dataset.elapsed))} elapsed`;
  }
}

function renderPin(s) {
  if (!s?.alive) return;
  const eff = effective(s);
  const reached = gatesOf(s.job).length > 0 || eff.status === "done";
  if (!reached || document.documentElement.dataset.layout === "report") {
    s.ctx.shell.setPinned(null);
    return;
  }
  const phone = Boolean(PHONE?.matches);
  const phase = eff.status === "done" ? "final" : eff.status === "awaiting_gate" ? "gate" : "checking";
  const jump = eff.status === "done" && !phone
    ? `<button type="button" class="ghost" data-jump="answer-${esc(s.job.id ?? s.jobId)}">Jump to answer ${icon("chev")}</button>`
    : "";
  s.ctx.shell.setPinned(compactRow(s.job.indicators ?? null, { phase, compact: pinCompact() }) + jump);
}

function setComposer(s, eff) {
  let state;
  if (ACTIVE.has(eff.status)) state = "running";
  else if (eff.status === "awaiting_gate") state = s.awaitingCustom ? "custom" : "gate";
  else state = "idle";
  if (state === s.composerState) return;
  s.composerState = state;
  if (state === "running") s.ctx.composer.setRunning(true, { canStop: false, title: NO_STOP });
  else if (state === "gate") s.ctx.composer.setRunning(true);
  else s.ctx.composer.setRunning(false);
}

function render(s) {
  if (!s.alive) return;
  const eff = effective(s);
  const input = inputOf(s);
  const gates = gatesOf(s.job);
  const closers = closersOf(s.job, gates.length);
  s.panel = panelShown();
  const segs = [["u", userMsg(input.shown, input)]];

  gates.forEach((entry, i) => {
    const open = i === gates.length - 1 && eff.status === "awaiting_gate";
    const reply = open ? null : decisionAt(s, i, closers, eff);
    segs.push([`g${i}`, gateMsg(s, i, entry, closers[i], open, reply)]);
    if (reply) segs.push([`d${i}`, userMsg(reply)]);
  });
  if (ACTIVE.has(eff.status)) segs.push([`r${gates.length}`, trackerMsg(s, eff, gates.length)]);
  else if (eff.status === "done") segs.push(["answer", answerMsg(s, { panel: s.panel })]);
  else if (s.gone) segs.push(["error", goneMsg()]);
  else if (eff.status === "error") segs.push(["error", errorMsg(s.job?.error ?? s.error, { retry: inputKnown(s) })]);
  else if (eff.status === "stopped") segs.push(["stopped", asst('<div class="a-text"><p>This check was stopped.</p></div>')]);
  if (s.localError && eff.status === "awaiting_gate" && gates.length === s.localError.count) {
    segs.push(["lerr", errorMsg(s.localError.message, { retry: false })]);
  }

  const added = reconcile(s, segs);
  tick(s);
  syncTicker(s, eff);
  s.ctx.shell.setTitle(shortSubject(input.shown));
  renderPin(s);
  s.ctx.shell.setReport(reportData(s, eff));
  setComposer(s, eff);
  mountActions(s);

  // a new message scrolls into view from its top, so a gate shows its question and
  // replies and the answer shows its verdict first
  if (added) scrollToTop(added);
}

/** Scroll the thread (only the thread, never the page) so `el` starts at its top. */
export function scrollToTop(el) {
  const scroller = el.closest(".thread");
  if (!scroller) return;
  scroller.scrollTop += el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8;
}

// ------------------------------------------------------------------ polling

function schedule(s) {
  clearTimeout(s.timer);
  if (s.alive && ACTIVE.has(effective(s).status)) s.timer = setTimeout(() => refresh(s), POLL_MS);
}

const TERMINAL = new Set(["done", "error", "stopped"]);

/** Take a job snapshot, unless it is older than the one already shown. */
function apply(s, job) {
  if (!s.alive || !job) return;
  const cur = s.job;
  if (cur) {
    if (TERMINAL.has(cur.status) && !TERMINAL.has(job.status)) return;
    if (gatesOf(job).length < gatesOf(cur).length) return;
    if (typeof job.updated === "string" && typeof cur.updated === "string" && job.updated < cur.updated) return;
  }
  s.job = job;
  // the history list shows each check's status and indicators: tell it when they change
  // (the first snapshot of an opened check is silent: nothing changed)
  const histKey = `${job.status}|${gatesOf(job).length}`;
  if (s.histKey !== undefined && s.histKey !== histKey) document.dispatchEvent(new Event("history:changed"));
  s.histKey = histKey;
  // the decision has run its course once the job reaches a new gate or the end
  if (s.pending && (TERMINAL.has(job.status) || gatesOf(job).length > s.pending.count)) s.pending = null;
  // a failed decision's message belongs to that gate only
  if (s.localError && (job.status !== "awaiting_gate" || gatesOf(job).length !== s.localError.count)) s.localError = null;
  render(s);
  schedule(s);
}

/** The quiet connection line under the thread (outside the live log): one update per change. */
function setConnection(text) {
  const el = document.getElementById("conn-status");
  if (el && el.textContent !== text) el.textContent = text;
}

/**
 * Fetch the job and show it. A failed fetch is not the end of the check (ruling R35): it
 * retries after 2 s, 4 s, 8 s, then every 15 s, and says "Reconnecting…" meanwhile. Only a
 * 404 (the server has no such check) is final.
 */
async function refresh(s) {
  if (!s.alive || !s.jobId) return;
  clearTimeout(s.timer);
  try {
    const job = await api.getJob(s.jobId);
    if (!s.alive) return;
    s.failures = 0;
    setConnection("");
    apply(s, job);
  } catch (err) {
    if (!s.alive) return;
    if (err.status === 404) {
      setConnection("");
      s.gone = true;
      s.job = { ...(s.job ?? {}), status: "error", error: err.message };
      s.pending = null;
      render(s);
      return;
    }
    s.failures += 1;
    setConnection(RECONNECTING);
    s.timer = setTimeout(() => refresh(s), Math.min(POLL_MS * 2 ** (s.failures - 1), BACKOFF_MAX_MS));
  }
}

// back on the tab: catch up now rather than at the next (possibly backed-off) poll
document.addEventListener("visibilitychange", () => {
  const s = session;
  if (document.visibilityState !== "visible" || !s?.alive || !s.jobId || s.deciding) return;
  if (s.failures > 0 || ACTIVE.has(effective(s).status)) refresh(s);
});

// ------------------------------------------------------------------ decisions

function disableReplies(s) {
  for (const b of s.ctx.thread.querySelectorAll(".gate[data-open] .reply")) b.disabled = true;
}

async function decide(s, decision, label, text) {
  const count = gatesOf(s.job).length;
  s.deciding = true;
  disableReplies(s);
  s.awaitingCustom = false;
  s.localError = null;
  s.decisions.set(count - 1, label);
  s.pending = { count, stage: decision === "stop" ? "consolidate" : decision === "document" ? "document" : "verify" };
  s.ctx.composer.setPlaceholder(THREAD_PLACEHOLDER);
  render(s);
  schedule(s);
  try {
    const job = await api.sendGate(s.jobId, decision, text);
    if (!s.alive) return;
    s.pending = null;
    apply(s, job);
  } catch (err) {
    if (!s.alive) return;
    s.pending = null;
    s.decisions.delete(count - 1);
    if (err.status !== 409) s.localError = { message: err.message, count };
    s.composerState = null;
    await refresh(s);
  } finally {
    s.deciding = false;
  }
}

function onReply(s, kind) {
  if (s.deciding || effective(s).status !== "awaiting_gate") return;
  if (kind === "custom") {
    // Dig / wrap stay available: the composer's next send becomes the custom decision
    s.awaitingCustom = true;
    setComposer(s, effective(s));
    s.ctx.composer.focusWith(ASK_PLACEHOLDER);
    return;
  }
  const dig = s.job?.gate?.kind === "post_snap" ? "document" : "go";
  decide(s, kind === "dig" ? dig : "stop", REPLY[kind]);
  // the reply buttons are now disabled: focus goes on to the composer (ruling R36)
  s.ctx.composer.focusWith();
}

function retry(s) {
  if (!inputKnown(s)) return;
  const input = inputOf(s);
  newCheck(s.ctx, { text: input.text, images: input.images, worry: input.worry });
}

const wired = new WeakSet();
function wire(thread) {
  if (wired.has(thread)) return;
  wired.add(thread);
  thread.addEventListener("click", (e) => {
    const s = session;
    if (!s || s.ctx.thread !== thread) return;
    const reply = e.target.closest(".gate[data-open] [data-decision]");
    if (reply && !reply.disabled) {
      onReply(s, reply.dataset.decision);
      return;
    }
    if (e.target.closest("[data-act=retry]")) {
      retry(s);
      return;
    }
    const toggle = e.target.closest("[data-toggle]");
    if (toggle) {
      const open = toggle.getAttribute("aria-expanded") !== "true";
      toggle.setAttribute("aria-expanded", String(open));
      const list = toggle.nextElementSibling;
      if (list?.matches("ol")) list.hidden = !open;
    }
  });
}

// "Jump to answer" lives in the pinned row, outside the thread.
document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-jump]");
  if (!btn) return;
  const target = document.getElementById(btn.dataset.jump);
  if (!target) return;
  scrollToTop(target);
  target.focus({ preventScroll: true });
});
onPinWidthChange(() => renderPin(session));
// marked + DOMPurify arrive async: the full report is drawn again as markdown once they have
addEventListener("load", () => session?.alive && session.html.size && render(session));
// a view change moves the cards between the thread and the panel
new MutationObserver(() => {
  if (session?.alive && session.panel !== panelShown()) render(session);
  else renderPin(session);
}).observe(document.documentElement, { attributes: true, attributeFilter: ["data-layout"] });

// ------------------------------------------------------------------ public

function begin(ctx, { jobId = null, input = null } = {}) {
  leaveCheck();
  ctx.thread.replaceChildren();
  ctx.shell.setReport(null);
  wire(ctx.thread);
  const s = {
    ctx, jobId, input, job: null, alive: true, timer: null, ticker: null,
    startedAt: new Date().toISOString(), html: new Map(), decisions: new Map(),
    findings: new Map(), gateSecs: new Map(), panel: false, pending: null, deciding: false, awaitingCustom: false, failures: 0,
    error: null, localError: null, composerState: null, gone: false,
    // a new check announced itself to the history list as queued; an opened one has no baseline
    histKey: input ? "queued|0" : undefined,
  };
  session = s;
  return s;
}

function showUrl(id) {
  const want = `check:${id}`;
  if (new URLSearchParams(location.search).get("c") !== want) history.pushState(null, "", `/app?c=${want}`);
}

/** Stop following the open check (polling, timers, pending callbacks). */
export function leaveCheck() {
  if (!session) return;
  setConnection("");
  session.alive = false;
  clearTimeout(session.timer);
  clearInterval(session.ticker);
  session = null;
}

/** Open check `jobId` in ctx.thread and follow it; resolves after the first render. */
export async function runCheck(ctx, { jobId }) {
  const s = begin(ctx, { jobId });
  showUrl(jobId);
  await refresh(s);
}

/**
 * Start a new staged check from the composer: the user's message and a tracker show at
 * once, then POST /api/jobs, put `?c=check:<id>` in the URL and follow the job.
 * Resolves to the job id, or null when it could not be started.
 */
export async function newCheck(ctx, { text, images = [], worry }) {
  const input = { text: text || (images.length ? IMAGE_ONLY_TEXT : ""), images, worry };
  const s = begin(ctx, { input });
  render(s);
  let id;
  try {
    ({ id } = await api.startCheck(input));
  } catch (err) {
    if (s.alive) {
      s.job = { status: "error", error: err.message, input: { text: input.text, worry } };
      render(s);
    }
    return null;
  }
  document.dispatchEvent(new Event("history:changed"));
  if (!s.alive) return id;
  s.jobId = id;
  showUrl(id);
  await refresh(s);
  return id;
}

/** True when the open gate waits for the composer's text ("Look at something specific…"). */
export function customPending() {
  return Boolean(session?.awaitingCustom && effective(session).status === "awaiting_gate");
}

/** Send the composer's text as the `custom` gate decision. */
export function sendCustom(text) {
  const s = session;
  if (!customPending() || !text) return false;
  decide(s, "custom", text, text);
  s.ctx.composer.focusWith();
  return true;
}

/**
 * Ruling R34: while a finished, stopped or failed check is open, text typed in the composer
 * is a follow-up question, sent like the follow-up chips (a quick chat that quotes the
 * verdict), never a new paid check. False when no such check is open or quick chats are off.
 */
export function followUp(text, images = []) {
  const s = session;
  if (!s?.alive || !s.jobId || s.gone || !TERMINAL.has(s.job?.status)) return false;
  if (typeof s.ctx.startChat !== "function" || s.ctx.quick === false) return false;
  s.ctx.startChat({ mode: "quick:scamshield", text: `${verdictQuote(s)}\n\n${text}`, images });
  return true;
}

/** The composer's Stop: the gate's stop decision when a gate is open (else Stop is disabled). */
export function requestStop() {
  const s = session;
  if (!s || s.deciding || effective(s).status !== "awaiting_gate") return;
  decide(s, "stop", REPLY.wrap);
  s.ctx.composer.focusWith();      // the Stop button it was pressed on is disabled now
}
