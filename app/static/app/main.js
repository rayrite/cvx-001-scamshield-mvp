// Boot for /app: read prefs, mount the shell and composer, render the empty state and
// history, and route `?c=check:<id>` / `?c=chat:<id>` to the conversation controllers.
// Sets <html data-ready="1"> when boot is done (the e2e tests wait for it).

import { applyPrefs, readPrefs } from "./prefs.js";
import { icon } from "./glyphs.js";
import { mountShell } from "./shell.js";
import { FOLLOW_UP, mountComposer } from "./composer.js";
import { history as fetchHistory } from "./api.js";
import { stopSpeaking } from "./actions.js";
import { customPending, followUp, leaveCheck, newCheck, requestStop, runCheck, sendCustom } from "./check-flow.js";
import { chatContinues, leaveChat, runChat, sendMessage } from "./chat-flow.js";
import { filterHistory, renderHistory } from "./history.js";

const html = document.documentElement;
const $ = (sel) => document.querySelector(sel);

// spec 7: suggestion cards (title, hint, prefill, mode, worry)
const SUGGESTIONS = [
  ["store", "Is this online store legit?", "Paste a link or a screenshot of the ad", "Is this store legit? ", "check", "legitimacy"],
  ["msg", "Is this text or email a scam?", "Paste it word for word. We won't open links.", "Is this message a scam? ", "check", "payment-safety"],
  ["recall", "Has this product been recalled?", "Name, model number or a photo of the label", "Has this been recalled? ", "skill:recall-check", null],
  ["bldg", "Can I trust this company?", "Complaints, lawsuits, hidden fees", "Can I trust this company? ", "skill:corpcheck", null],
];
const PLACEHOLDER = { empty: "Paste a link, a message, or describe what you saw…", thread: "Ask a follow-up…" };

// Conversation controllers, keyed by the `?c=<kind>:<id>` prefix, each called as
// fn(ctx, id) and resolved after the first render.
const routes = {
  check: (ctx, id) => runCheck(ctx, { jobId: id }),
  chat: (ctx, id) => runChat(ctx, { conversationId: id }),
};

async function getJSON(path) {
  const resp = await fetch(path);
  if (!resp.ok) throw new Error(`${path}: HTTP ${resp.status}`);
  return resp.json();
}

// what `?mode=` may preselect in the picker (/check?mode= and /chat?mode= redirect here with it)
const PICKABLE = ["check", "skill:recall-check", "skill:corpcheck", "skill:product-dig"];
function modeFromUrl(search) {
  const want = new URLSearchParams(search).get("mode") ?? "";
  return [want, `skill:${want}`].find((m) => PICKABLE.includes(m)) ?? null;
}

function parseRoute(search) {
  const m = /^(check|chat):(.+)$/.exec(new URLSearchParams(search).get("c") ?? "");
  return m ? { kind: m[1], id: m[2] } : null;
}

async function boot() {
  // Everything that decides the layout runs synchronously, before the first await:
  // module scripts execute before DOMContentLoaded, so the first paint is already the
  // right view and the empty state (no flash of the Classic headline or the docked
  // composer while /api/health and /api/features are in flight).
  const prefs = readPrefs();       // reads only; never writes defaults (R7)
  applyPrefs(html, prefs);
  const shell = mountShell(document.body, { prefs, demo: false });

  const form = $("#composer");
  const textarea = $("#composer-input");
  const col = $("#thread-col");
  const modeSel = $("#composer-mode");

  const composer = mountComposer(form, {
    onSend({ text, images, mode, worry }) {
      // the open gate asked "What should we look at?": this text is the custom decision
      if (customPending()) return sendCustom(text);
      // text typed under a finished check is a follow-up question, not a new paid check (R34)
      if (mode === "check" && followUp(text, images)) return true;
      // a message typed while a chat is open belongs to that chat (false when it is busy)
      if (chatContinues(mode)) return sendMessage(text, images);
      if (mode === FOLLOW_UP) return false;      // no chat to follow up (the picker is reset on leaving one)
      if (mode === "check") {
        startCheck({ text, images, worry });
        return true;
      }
      startChat({ mode, text, images });
      return true;
    },
    onStop() {
      requestStop();
    },
  });

  // startChat and home are for the flows: a follow-up chip starts a chat, a deleted chat
  // goes back to the empty state. quick: false once the features say quick chats are off.
  const ctx = { thread: col, shell, composer, quick: true, startChat: (input) => startChat(input), home };

  // A new conversation (a staged check, a chat skill, a follow-up chip's quick check)
  // always starts on a clean thread (spec 4.2).
  function freshThread() {
    leaveCheck();
    leaveChat();
    stopSpeaking();
    col.replaceChildren();
    enterThread();
    composer.setPlaceholder(PLACEHOLDER.thread);
  }
  function startCheck(input) {
    freshThread();
    newCheck(ctx, input);
  }
  function startChat(input) {
    freshThread();
    runChat(ctx, input);
  }

  function home() {
    go(null);
    textarea.focus();
  }

  // ---------------------------------------------------------------- empty state <-> thread
  function showEmpty() {
    leaveCheck();
    leaveChat();
    stopSpeaking();
    col.innerHTML = "";
    $("#thread").hidden = true;
    $("#empty").hidden = false;
    $("#hero-slot").append(form);
    html.dataset.empty = "";
    textarea.placeholder = PLACEHOLDER.empty;
    // "Follow-up" belongs to the chat that was open: a new conversation starts from the first entry
    if (modeSel.value === FOLLOW_UP) composer.setMode([...modeSel.options].find((o) => !o.hidden)?.value);
    shell.setTitle(null);
    shell.setPinned(null);
    shell.setReport(null);
    composer.setRunning(false);
  }
  function enterThread() {
    if (!html.hasAttribute("data-empty")) return;
    const hadFocus = form.contains(document.activeElement);
    $("#empty").hidden = true;
    $("#thread").hidden = false;
    $("#dock").append(form);
    html.removeAttribute("data-empty");
    textarea.placeholder = PLACEHOLDER.thread;
    if (hadFocus) textarea.focus();
  }

  $("#suggestions").innerHTML = SUGGESTIONS.map(([ico, title, hint], i) =>
    `<button type="button" class="sug" data-sug="${i}"><span class="si">${icon(ico)}</span>` +
    `<span><b>${title}</b><span class="sd">${hint}</span></span></button>`).join("");
  $("#suggestions").addEventListener("click", (e) => {
    const card = e.target.closest("[data-sug]");
    if (!card) return;
    const [, , , prefill, mode, worry] = SUGGESTIONS[Number(card.dataset.sug)];
    composer.prefill(prefill, mode, worry);
  });

  // ---------------------------------------------------------------- history
  const historyEl = $("#history");
  let historyLoads = 0;          // only the newest request may draw (events can overlap)
  async function loadHistory() {
    const mine = ++historyLoads;
    try {
      const data = await fetchHistory(50);
      if (mine === historyLoads) renderHistory(historyEl, data.items ?? [], { activeId: parseRoute(location.search)?.id });
    } catch {
      if (mine === historyLoads) historyEl.innerHTML = '<p class="sb-none">Past checks could not be loaded.</p>';
    }
  }
  // the open conversation is marked without waiting for a reload of the list
  function markActive(id) {
    for (const row of historyEl.querySelectorAll(".sb-item[data-id]")) {
      if (row.dataset.id === id) row.setAttribute("aria-current", "page");
      else row.removeAttribute("aria-current");
    }
  }
  historyEl.addEventListener("click", (e) => {
    const item = e.target.closest("[data-kind][data-id]");
    if (item) go({ kind: item.dataset.kind, id: item.dataset.id });
  });
  $("#history-search").addEventListener("input", (e) => filterHistory(historyEl, e.target.value));
  // flows announce a new or changed conversation with this event
  document.addEventListener("history:changed", loadHistory);

  // ---------------------------------------------------------------- routing
  async function open(route) {
    markActive(route?.id);
    if (!route || !routes[route.kind]) {
      showEmpty();
      return;
    }
    showEmpty();
    enterThread();
    await routes[route.kind](ctx, route.id);
  }
  function go(route) {
    const url = route ? `/app?c=${route.kind}:${encodeURIComponent(route.id)}` : "/app";
    history.pushState(null, "", url);
    return open(route);
  }
  addEventListener("popstate", () => open(parseRoute(location.search)));

  document.body.addEventListener("shell:new", () => {
    go(null);
    textarea.focus();
  });
  document.body.addEventListener("shell:start-with", (e) => {
    go(null);
    composer.setMode(e.detail.mode);
    composer.focusWith();
  });

  showEmpty();
  const urlMode = modeFromUrl(location.search);
  if (urlMode) composer.setMode(urlMode);
  // A deep link opens its conversation now, not after the fetches below, and nothing
  // re-opens the route later: a check sent in the meantime must not be wiped (R15).
  const opening = open(parseRoute(location.search));

  // ---------------------------------------------------------------- server state
  const [health, features] = await Promise.all([
    getJSON("/api/health").catch(() => ({})),
    getJSON("/api/features").catch(() => ({})),
  ]);
  $("#demo-badge").hidden = !health.demo_mode;
  // flags: drop what is switched off (an unknown flag counts as on)
  const eff = features.effective ?? {};
  const unavailable = (mode) => (mode === "check" ? eff.check === false : mode === FOLLOW_UP ? eff.quick === false : eff.chat === false);
  ctx.quick = eff.quick !== false;
  for (const opt of [...$("#composer-mode").options]) if (unavailable(opt.value)) opt.remove();
  composer.setMode($("#composer-mode").value);
  for (const el of document.querySelectorAll("#sidebar [data-mode]")) el.hidden = unavailable(el.dataset.mode);
  for (const card of document.querySelectorAll("#suggestions [data-sug]")) {
    card.hidden = unavailable(SUGGESTIONS[Number(card.dataset.sug)][4]);
  }
  $("#learn-link").hidden = eff.learning === false;

  await Promise.all([loadHistory(), opening]);
  html.dataset.ready = "1";
}

boot();
