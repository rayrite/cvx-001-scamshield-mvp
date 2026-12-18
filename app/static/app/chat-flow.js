// Chat-skill conversations inside /app: recall check, company background, product deep-dig
// (modes skill:*) and the quick check a staged answer's follow-up chip starts
// (quick:scamshield). Spec 4.4, 6.3, 6.5.
//
// The thread is derived from the conversation's messages every time they change: each user
// message is a bubble, each assistant reply an assistant message (verdict block and the
// three indicator cards, evidence, sources, the report text, message actions), and while a
// turn is in flight or has failed, the user's message is followed by a waiting or error
// message. Segments are keyed, so a reply that has not changed is never rebuilt.
//
// A reply that is not settled (ripeness is not Low) in a skill conversation ends with the
// "Your call: dig deeper?" replies: "Yes, dig deeper" sends "go", "No, wrap up now" sends
// "stop" and "Look at something specific…" focuses the composer, whose next text is the
// message. A settled reply ends with the follow-up chips instead.
//
// The pinned indicator row (spec 4.5) shows the latest reply's three indicators, as it does
// for a staged check. In Report view (spec 4.4) that latest reply keeps the verdict block and
// the compact row in the thread, and the report panel holds its cards, evidence and sources.
//
// ctx = {thread: #thread-col, shell, composer, home?}. One chat is open at a time;
// leaveChat() clears the pinned row and makes every pending callback a no-op.

import * as api from "./api.js";
import { FOLLOW_UPS, cleanMarkdown, messageActions } from "./actions.js";
import { FOLLOW_UP } from "./composer.js";
import { asst, fullReport, onPinWidthChange, pinCompact, reconcile, scrollToTop, userMsg } from "./check-flow.js";
import { esc, icon, verdictGlyph, BANDS } from "./glyphs.js";
import { compactRow, indicatorCards, REC_COPY, SEPARATE_NOTE } from "./indicators-view.js";
import { PANEL_POINTER, panelShown, sheetButton } from "./report-panel.js";
import { evidenceCards, sourcePills, todoList } from "./sections-view.js";

const REPLY = { dig: "Yes, dig deeper", wrap: "No, wrap up now", custom: "Look at something specific…" };
const SENDS = { dig: "go", wrap: "stop" };            // spec 6.3: what the replies send
const SHOWN = { go: REPLY.dig, stop: REPLY.wrap };      // ...and how a stored "go" / "stop" reads back
const ASK_PLACEHOLDER = "What should we look at?";
const THREAD_PLACEHOLDER = "Ask a follow-up…";
const FULL = "This conversation is full — start a new check.";   // spec 6.5, verbatim
const WAITING = "Looking into it. This can take a minute or two.";
const WAIT_TITLE = "Please wait for the answer";
const OFFLINE = "We couldn't reach the server. Check your connection and try again.";
const SCREENSHOTS_ONLY = "(screenshots only)";            // what the server stores for an image-only turn

let session = null;

const isSkill = (mode) => /^skill:/.test(mode ?? "");
const bandOf = (ind) => (Object.hasOwn(BANDS, ind?.verdict?.band) ? ind.verdict.band : null);
const hasIndicators = (ind) => Boolean(bandOf(ind) || ind?.confidence?.level || ind?.ripeness?.level);

/** A reply is settled (the skill has nothing left to dig into) when its ripeness is Low. */
const isSettled = (m) => m?.indicators?.ripeness?.level === "low";

/** The leading "> " lines of a message (a quoted earlier verdict) and the text after them. */
export function splitQuote(text) {
  const lines = String(text ?? "").split("\n");
  let n = 0;
  while (n < lines.length && /^>/.test(lines[n])) n += 1;
  if (!n) return { quote: null, body: String(text ?? "") };
  return {
    quote: lines.slice(0, n).map((l) => l.replace(/^>\s?/, "")).join("\n").trim(),
    body: lines.slice(n).join("\n").trim(),
  };
}

/** Which reply a user message answers: "go" and "stop" are the two buttons, anything else is custom. */
const kindOf = (text) => {
  const t = String(text ?? "").trim().toLowerCase();
  return t === "go" ? "dig" : t === "stop" ? "wrap" : "custom";
};

// ------------------------------------------------------------------ markup

function verdictBlock(ind, phase, { row = false } = {}) {
  const band = bandOf(ind);
  const top = band
    ? `<div class="v-top">${verdictGlyph(band, "gl", { decorative: true })}<div>` +
      `<div class="k">${phase === "final" ? "What we found" : "What we found so far"}</div>` +
      `<h3 class="disp">${esc(BANDS[band].label)}</h3></div></div>`
    : "";
  const inds = row
    ? `<div class="v-row">${compactRow(ind, { phase })}</div>`
    : indicatorCards(ind, { phase }) + (phase === "final" ? `<p class="why3">${SEPARATE_NOTE}</p>` : "");
  return `<div class="v-card"${band ? ` data-band="${band}"` : ""}>${top}${inds}</div>`;
}

/**
 * "Your call: dig deeper?" under a reply that is not settled. Open: the replies are live
 * and the recommended one is primary. Past: they are disabled and the one that was chosen
 * is marked.
 */
function callBlock(id, ind, { open, chosen }) {
  // the same rule as the check gates (indicators-view gateCard): the primary reply follows
  // the server's `recommend`; the §5.4 sentence needs a reported ripeness it agrees with
  const lvl = ind?.ripeness?.level ?? null;
  const rec = lvl === "low" || ind?.recommend === "wrap" ? "wrap" : "dig";
  // a reply that reports no indicator at all has nothing to base a recommendation on
  const tag = lvl === "medium" ? "Optional" : hasIndicators(ind) ? "Recommended" : null;
  const agrees = lvl === "medium" || (lvl === "low" && rec === "wrap") || (lvl === "high" && rec === "dig");
  const why = lvl && agrees ? `<p class="why-rec">${REC_COPY[lvl]}</p>` : "";
  const btn = (kind) => {
    const pri = open && kind === rec;
    const mine = !open && chosen === kind;
    return `<button type="button" class="reply${pri ? " pri" : ""}${mine ? " chosen" : ""}" data-chat-reply="${kind}"${open ? "" : " disabled"}>` +
      `${mine ? `${icon("done")}<span class="sr">Your choice: </span>` : ""}${REPLY[kind]}` +
      `${pri && tag ? ` <span class="rec">${tag}</span>` : ""}</button>`;
  };
  return `<section class="gate chat-call${open ? "" : " past"}" aria-labelledby="${esc(id)}">` +
    `<h3 id="${esc(id)}">Your call: dig deeper?${open ? "" : ' <span class="answered">Answered</span>'}</h3>${why}` +
    `<div class="replies" role="group" aria-label="Choose what happens next">${btn("dig")}${btn("wrap")}${btn("custom")}</div></section>`;
}

/** A reply's sections: the server's split, or the whole text as the full report. */
const sectionsOf = (m) => m.sections ?? { against: [], for: [], todo: [], sources: [], rest: cleanMarkdown(m.content) };

/** The source pills for a reply that has no source list of its own. */
const stageSources = (m) => m.sources.map((src, n) => ({ n: n + 1, title: src.title || src.media || null, url: src.link || null }));

/** The index of the latest reply that reports indicators (what the pinned row and the panel show), or -1. */
function latestIndicated(s) {
  for (let i = s.messages.length - 1; i >= 0; i -= 1) {
    const m = s.messages[i];
    if (m.role === "assistant" && hasIndicators(m.indicators)) return i;
  }
  return -1;
}

function replyMsg(s, i, m) {
  const ind = m.indicators ?? null;
  const settled = isSettled(m);
  // a skill reply that is not settled is still provisional; a quick check is a single pass
  const phase = !isSkill(s.mode) || settled ? "final" : "gate";
  const last = i === s.messages.length - 1;
  const idle = last && !s.turn;
  const prefix = `src-${s.cid}-${i}`;
  const sec = sectionsOf(m);
  // the reply the panel shows keeps the verdict and the row only while the panel is on screen
  const slim = panelShown() && i === s.panelAt;

  let pills = sourcePills(sec, { prefix });
  if (!pills && Array.isArray(m.sources) && m.sources.length) pills = sourcePills({ sources: stageSources(m) }, { prefix });
  const when = new Date(m.ts ?? Date.now());
  const date = Number.isNaN(when.getTime()) ? "" : when.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const caveat = phase === "final" && hasIndicators(ind)
    ? `<p class="caveat">${icon("lock")} This is a snapshot of public evidence on ${esc(date)}, not a guarantee.</p>`
    : "";

  let call = "";
  if (isSkill(s.mode) && !settled) {
    const answer = s.messages[i + 1]?.content ?? s.turn?.text ?? null;
    call = callBlock(`call-${s.cid}-${i}`, ind, { open: idle, chosen: idle || answer === null ? null : kindOf(answer) });
  }
  const chips = idle && phase === "final";

  const body = slim
    ? `<div class="a-text"><p>${PANEL_POINTER}</p></div>`
    : evidenceCards(sec, { prefix }) + todoList(sec, { prefix }) + pills + fullReport(sec) +
      (i === s.panelAt ? sheetButton() : "");

  return asst(
    (hasIndicators(ind) ? verdictBlock(ind, phase, { row: slim }) : "") + body +
    caveat + call +
    `<div class="act-slot" data-slot="${i}" data-chips="${chips ? 1 : 0}"></div>`,
    " chat-msg");
}

function waitMsg() {
  return asst(`<div class="a-text" role="status"><span class="si">${icon("run", "", "dot-s")}</span> ${WAITING}</div>`);
}

function errorMsg(err) {
  const full = err.status === 409;
  const message = full ? FULL : err.status ? err.message : OFFLINE;
  const button = full
    ? '<button type="button" class="reply" data-act="new">New check</button>'
    : '<button type="button" class="reply" data-chat-act="retry">Try again</button>';
  return asst(`<div class="a-text err"><p>${esc(message)}</p>${button}</div>`);
}

function openErrorMsg(err) {
  const gone = err.status === 404;
  const button = gone
    ? '<button type="button" class="reply" data-act="new">New check</button>'
    : '<button type="button" class="reply" data-chat-act="reopen">Try again</button>';
  return asst(`<div class="a-text err"><p>${esc(err.status ? err.message : OFFLINE)}</p>${button}</div>`);
}

/** What a user bubble shows: the button a stored "go" / "stop" stood for, or the text itself. */
function bubble(s, content, images) {
  const { quote, body } = splitQuote(content);
  let text = isSkill(s.mode) && SHOWN[body.trim().toLowerCase()] ? SHOWN[body.trim().toLowerCase()] : body;
  if (images.length && text === SCREENSHOTS_ONLY) text = "";
  return userMsg(text, { images, quote });
}

// ------------------------------------------------------------------ rendering

function titleOf(s) {
  const first = s.messages.find((m) => m.role === "user")?.content ?? s.turn?.text ?? "";
  const { body, quote } = splitQuote(first);
  const line = (body || quote || "").split("\n")[0].trim();
  if (line) return line.length > 48 ? `${line.slice(0, 47).trimEnd()}…` : line;
  return s.title || "Conversation";
}

function render(s) {
  if (!s.alive) return null;
  s.panelAt = latestIndicated(s);
  s.panel = panelShown();
  const segs = [];
  s.messages.forEach((m, i) => {
    segs.push(m.role === "user" ? [`u${i}`, bubble(s, m.content, m.images ?? [])] : [`a${i}`, replyMsg(s, i, m)]);
  });
  const n = s.messages.length;
  if (s.turn) {
    // the pending bubble has the key its stored twin will have, so it is not rebuilt on success
    segs.push([`u${n}`, bubble(s, s.turn.text || (s.turn.images.length ? "" : SCREENSHOTS_ONLY), s.turn.images)]);
    segs.push([`a${n + 1}`, s.turn.status === "sending" ? waitMsg() : errorMsg(s.turn.error)]);
  }
  if (s.openError) segs.push(["open-error", openErrorMsg(s.openError)]);

  const added = reconcile(s, segs);
  mountSlots(s);
  renderPin(s);
  s.ctx.shell.setReport(reportData(s));
  s.ctx.shell.setTitle(s.messages.length || s.turn ? titleOf(s) : null);
  const state = s.turn?.status === "sending" ? "running" : "idle";
  if (state !== s.composerState) {
    s.composerState = state;
    if (state === "running") s.ctx.composer.setRunning(true, { canStop: false, title: WAIT_TITLE, label: WAIT_TITLE });
    else s.ctx.composer.setRunning(false);
  }
  return added;
}

/**
 * The pinned row: the indicators of the latest reply that reports any (a prose follow-up
 * keeps the row of the answer it follows up), provisional until the skill settles.
 */
function renderPin(s) {
  if (!s?.alive) return;
  const shell = s.ctx.shell;
  const latest = s.messages[latestIndicated(s)] ?? null;
  if (!latest || panelShown()) {
    shell.setPinned(null);
    return;
  }
  const phase = !isSkill(s.mode) || isSettled(latest) ? "final" : "gate";
  shell.setPinned(compactRow(latest.indicators, { phase, compact: pinCompact() }));
}

/**
 * The report panel's data (report-panel.js): the latest reply that reports indicators. A
 * skill reply that is not settled is preliminary, and "checking" while the next turn runs.
 */
function reportData(s) {
  const m = s.messages[s.panelAt];
  if (!m) return null;
  const phase = !isSkill(s.mode) || isSettled(m) ? "final" : s.turn?.status === "sending" ? "checking" : "gate";
  const sections = sectionsOf(m);
  return { phase, ind: m.indicators, sections, sources: m.sources?.length ? stageSources(m) : [], full: fullReport(sections) };
}

/** Message actions under each reply (once per slot; a rebuilt message gets a fresh slot). */
function mountSlots(s) {
  for (const slot of s.ctx.thread.querySelectorAll(".act-slot[data-slot]:not([data-mounted])")) {
    const i = Number(slot.dataset.slot);
    const m = s.messages[i];
    if (!m || m.role !== "assistant") continue;
    messageActions(slot, {
      id: `${s.cid}.${i}`,
      text: cleanMarkdown(m.content),
      filename: `scamshield-${s.cid}.md`,
      title: `ScamShield: ${titleOf(s)}`,
      onDelete: () => remove(s),
      followUps: slot.dataset.chips === "1" ? FOLLOW_UPS.chat : [],
      onFollowUp: (label) => send(s, label),
    });
  }
}

// ------------------------------------------------------------------ sending

function showUrl(cid) {
  const want = `chat:${cid}`;
  if (new URLSearchParams(location.search).get("c") !== want) history.pushState(null, "", `/app?c=${want}`);
}

/** One turn: POST /api/chat, then show the reply (or the error). Returns false when busy. */
async function send(s, text, images = []) {
  if (!s.alive || s.turn?.status === "sending") return false;
  s.turn = { text, images, status: "sending" };
  s.awaitingCustom = false;
  s.ctx.composer.setPlaceholder(THREAD_PLACEHOLDER);
  const pending = render(s);
  if (pending) scrollToTop(pending);
  try {
    const r = await api.sendChat({ mode: s.mode, text, images, conversation_id: s.cid });
    document.dispatchEvent(new Event("history:changed"));
    if (!s.alive) return true;
    const fresh = !s.cid;
    s.cid = r.conversation_id;
    s.mode = r.mode ?? s.mode;
    s.messages.push(
      { role: "user", content: text || SCREENSHOTS_ONLY, images },
      { role: "assistant", content: r.reply, sources: r.sources ?? [], indicators: r.indicators ?? null,
        sections: r.sections ?? null, ts: new Date().toISOString() });
    s.turn = null;
    if (fresh) showUrl(s.cid);
    render(s);
    const reply = s.ctx.thread.querySelector(`[data-seg="a${s.messages.length - 1}"]`);
    if (reply) scrollToTop(reply);
  } catch (err) {
    if (!s.alive) return true;
    s.turn = { text, images, status: "failed", error: err };
    const shown = render(s);
    if (shown) scrollToTop(shown);
  }
  return true;
}

async function remove(s) {
  try {
    await api.deleteConversation(s.cid);
  } catch (err) {
    if (err.status !== 404) throw err;       // already gone counts as deleted
  }
  document.dispatchEvent(new Event("history:changed"));
  s.ctx.home?.();
}

// ------------------------------------------------------------------ events

const wired = new WeakSet();
function wire(thread) {
  if (wired.has(thread)) return;
  wired.add(thread);
  thread.addEventListener("click", (e) => {
    const s = session;
    if (!s || !s.alive || s.ctx.thread !== thread) return;
    const reply = e.target.closest("[data-chat-reply]");
    if (reply && !reply.disabled) {
      const kind = reply.dataset.chatReply;
      if (kind === "custom") {
        // the composer's next text is the message; nothing is sent until then
        s.awaitingCustom = true;
        s.ctx.composer.focusWith(ASK_PLACEHOLDER);
      } else {
        send(s, SENDS[kind]);
        // the replies are disabled while the turn runs: focus goes on to the composer (R36)
        s.ctx.composer.focusWith();
      }
      return;
    }
    const act = e.target.closest("[data-chat-act]")?.dataset.chatAct;
    if (act === "retry" && s.turn?.status === "failed") send(s, s.turn.text, s.turn.images);
    if (act === "reopen") runChat(s.ctx, { conversationId: s.cid });
  });
}

// ------------------------------------------------------------------ public

function begin(ctx, { cid = null, mode = null } = {}) {
  leaveChat();
  ctx.thread.replaceChildren();
  wire(ctx.thread);
  ctx.shell.setPinned(null);
  ctx.shell.setReport(null);
  const s = {
    ctx, cid, mode, title: "", messages: [], turn: null, openError: null, alive: true,
    html: new Map(), awaitingCustom: false, composerState: null, panelAt: -1, panel: false,
  };
  session = s;
  return s;
}

/** Stop following the open chat (pending callbacks become no-ops). */
export function leaveChat() {
  if (session) {
    session.alive = false;
    session.ctx.shell.setPinned(null);
  }
  session = null;
}

// The pinned row follows the viewport width and the view (it is hidden in Report), and a
// view change moves the cards between the thread and the panel.
onPinWidthChange(() => renderPin(session));
// marked + DOMPurify arrive async: the full report is drawn again as markdown once they have
addEventListener("load", () => session?.alive && session.html.size && render(session));
new MutationObserver(() => {
  if (session?.alive && session.panel !== panelShown()) render(session);
  else renderPin(session);
}).observe(document.documentElement, { attributes: true, attributeFilter: ["data-layout"] });

/**
 * Open a chat in ctx.thread. With `conversationId`, load the stored conversation (its own
 * mode wins). Without it, start a fresh one in `mode`, and send `text` / `images` as its
 * first message when given. Resolves after the first render.
 */
export async function runChat(ctx, { conversationId = null, mode = null, text = "", images = [] } = {}) {
  const s = begin(ctx, { cid: conversationId, mode });
  if (!conversationId) {
    if (mode) ctx.composer.setMode(mode);      // a chip's quick chat shows "Follow-up" in the picker
    if (text || images.length) await send(s, text, images);
    return;
  }
  try {
    const conv = await api.getConversation(conversationId);
    if (!s.alive) return;
    s.mode = conv.mode ?? mode;
    s.title = conv.title ?? "";
    s.messages = Array.isArray(conv.messages) ? conv.messages : [];
    ctx.composer.setMode(s.mode);
    ctx.composer.setPlaceholder(THREAD_PLACEHOLDER);
  } catch (err) {
    if (s.alive) {
      s.openError = err;
      render(s);
    }
    return;
  }
  render(s);
  // a long conversation opens at its latest message
  if (s.messages.length > 2 && ctx.thread.lastElementChild) scrollToTop(ctx.thread.lastElementChild);
}

/**
 * True when a message typed in the composer belongs to the open chat. A chat is bound to its
 * picker entry ("Follow-up" for a quick chat), so choosing another one starts a new
 * conversation.
 */
export function chatContinues(mode) {
  const s = session;
  return Boolean(s?.alive) && (!mode || s.mode === mode || (mode === FOLLOW_UP && !isSkill(s.mode)));
}

/** Send the composer's text in the open chat. Returns false when no chat is open or it is busy. */
export function sendMessage(text, images = []) {
  const s = session;
  if (!s?.alive || s.turn?.status === "sending") return false;
  send(s, text, images);
  return true;
}
