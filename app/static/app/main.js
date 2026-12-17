// Boot for /app: read prefs, mount the shell and composer, render the empty state and
// history, and route `?c=check:<id>` / `?c=chat:<id>` to the conversation controllers.
// Sets <html data-ready="1"> when boot is done (the e2e tests wait for it).

import { applyPrefs, readPrefs } from "./prefs.js";
import { esc, icon, verdictGlyph } from "./glyphs.js";
import { mountShell } from "./shell.js";
import { mountComposer } from "./composer.js";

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

// Conversation controllers, keyed by the `?c=<kind>:<id>` prefix. Placeholders until
// Tasks 8-9 plug in check-flow.js / chat-flow.js: each is called as fn(ctx, id).
const routes = {
  check: async () => {},
  chat: async () => {},
};

async function getJSON(path) {
  const resp = await fetch(path);
  if (!resp.ok) throw new Error(`${path}: HTTP ${resp.status}`);
  return resp.json();
}

// Placeholder history list (Task 9's history.js renderHistory(listEl, items, {activeId})
// replaces it): one button per item with its verdict glyph, newest first.
function renderHistory(listEl, items, { activeId } = {}) {
  if (!items.length) {
    listEl.innerHTML = '<p class="sb-none">No checks yet.</p>';
    return;
  }
  listEl.innerHTML = items.map((it) => {
    const running = it.status === "queued" || it.status === "running";
    const band = it.indicators?.verdict?.band ?? null;
    const glyph = running ? icon("run", "Checking", "dot-s") : verdictGlyph(band, "dot-s");
    const on = it.id === activeId ? ' aria-current="page"' : "";
    return `<button type="button" class="sb-item" data-kind="${esc(it.kind)}" data-id="${esc(it.id)}"${on}>` +
      `<span class="st">${glyph}</span><span class="t">${esc(it.title || "Untitled check")}</span></button>`;
  }).join("");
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
  let current = null;              // {kind, id} of the open conversation

  const composer = mountComposer(form, {
    onSend({ text, images }) {
      // Placeholder until Task 8/9 send to /api/jobs or /api/chat: echo the user bubble.
      enterThread();
      const imgs = images.length
        ? `<div class="u-imgs">${images.map((src, i) => `<img src="${esc(src)}" alt="Screenshot ${i + 1}">`).join("")}</div>`
        : "";
      col.insertAdjacentHTML("beforeend", `<div class="msg user"><div class="u-bub">${imgs}${esc(text)}</div></div>`);
      $("#thread").scrollTop = $("#thread").scrollHeight;
    },
    onStop() {},
  });

  const ctx = { thread: col, shell, composer };

  // ---------------------------------------------------------------- empty state <-> thread
  function showEmpty() {
    current = null;
    col.innerHTML = "";
    $("#thread").hidden = true;
    $("#empty").hidden = false;
    $("#hero-slot").append(form);
    html.dataset.empty = "";
    textarea.placeholder = PLACEHOLDER.empty;
    shell.setTitle(null);
    shell.setPinned(null);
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
  async function loadHistory() {
    try {
      const data = await getJSON("/api/history?limit=50");
      renderHistory(historyEl, data.items ?? [], { activeId: current?.id });
    } catch {
      historyEl.innerHTML = '<p class="sb-none">Past checks could not be loaded.</p>';
    }
  }
  historyEl.addEventListener("click", (e) => {
    const item = e.target.closest("[data-kind][data-id]");
    if (item) go({ kind: item.dataset.kind, id: item.dataset.id });
  });
  // flows announce a new or changed conversation with this event
  document.addEventListener("history:changed", loadHistory);

  // ---------------------------------------------------------------- routing
  async function open(route) {
    if (!route || !routes[route.kind]) {
      showEmpty();
      return;
    }
    showEmpty();
    enterThread();
    current = route;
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

  // ---------------------------------------------------------------- server state
  const [health, features] = await Promise.all([
    getJSON("/api/health").catch(() => ({})),
    getJSON("/api/features").catch(() => ({})),
  ]);
  $("#demo-badge").hidden = !health.demo_mode;
  // flags: drop what is switched off (an unknown flag counts as on)
  const eff = features.effective ?? {};
  const unavailable = (mode) => (mode === "check" ? eff.check === false : eff.chat === false);
  for (const opt of [...$("#composer-mode").options]) if (unavailable(opt.value)) opt.remove();
  composer.setMode($("#composer-mode").value);
  for (const el of document.querySelectorAll("#sidebar [data-mode]")) el.hidden = unavailable(el.dataset.mode);
  for (const card of document.querySelectorAll("#suggestions [data-sug]")) {
    card.hidden = unavailable(SUGGESTIONS[Number(card.dataset.sug)][4]);
  }
  $("#learn-link").hidden = eff.learning === false;

  await Promise.all([loadHistory(), open(parseRoute(location.search))]);
  html.dataset.ready = "1";
}

boot();
