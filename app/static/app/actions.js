// Message actions and follow-up chips under an answer (spec 4.4).
//
//   Read aloud (hidden without speechSynthesis) · Share with family · Copy · Helpful ·
//   More (Download report, Delete check) and up to three follow-up chips.
//
// messageActions(el, opts) fills `el` and wires it; it is idempotent (el.dataset.mounted),
// so a flow can call it after every render for the slots that are new. Nothing is stored
// except "ss.helpful.<id>" = "1", written only when Helpful is pressed (controller R7).

import { esc, icon } from "./glyphs.js";

/** Follow-up chips, fixed per mode (spec 4.4, verbatim). */
export const FOLLOW_UPS = {
  check: ["How do I get my money back?", "How do I report this?", "Write a message to warn my family"],
  chat: ["Dig into one finding", "What should I do next?", "Explain this in simpler words"],
};

const DELETE_CONFIRM = "Delete this check? It will be removed from your list and can't be brought back.";
const NOTE_MS = 3000;

export const helpfulKey = (id) => `ss.helpful.${id}`;

// ------------------------------------------------------------------ pure text helpers

/** Model text without its machine-readable HTML comments (AGENTMETA), trimmed. */
export function cleanMarkdown(text) {
  return String(text ?? "").replace(/<!--[\s\S]*?-->/g, "").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Markdown as plain sentences: no markers, link text only (or "text (url)" with
 * `urls`), no citation numbers. What a speech synthesizer should read.
 * No lookbehind in any pattern: Safari before 16.4 cannot parse it, and an unparseable
 * regex literal would stop this module (and so the whole app) from loading.
 */
export function plainText(md, { urls = false } = {}) {
  return cleanMarkdown(md)
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\(((?:[^\s()]|\([^\s()]*\))+)(?:\s+"[^"]*")?\)/g, (_, label, url) =>
      (urls && /^https?:\/\//i.test(url) ? `${label} (${url})` : label))
    .replace(/(^|[^\w\]])\[\d{1,3}\](?!\()/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "- ")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[^\w*])[*_]([^\s*_](?:[^*_]*?[^\s*_])?)[*_](?![\w*])/g, "$1$2")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ------------------------------------------------------------------ browser helpers

function canSpeak() {
  return Boolean(globalThis.speechSynthesis) && typeof globalThis.SpeechSynthesisUtterance === "function";
}

let speaking = null;     // the stop-reading callback of the message being read aloud

/** Stop reading aloud (called when the conversation changes). */
export function stopSpeaking() {
  if (speaking) speaking();
  else if (canSpeak()) globalThis.speechSynthesis.cancel();
}

/** Copy `text` to the clipboard; true when it worked. */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.append(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

function downloadMarkdown(text, filename) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function readHelpful(id) {
  try {
    return globalThis.localStorage?.getItem(helpfulKey(id)) === "1";
  } catch {
    return false;
  }
}

function writeHelpful(id, on) {
  try {
    if (on) globalThis.localStorage?.setItem(helpfulKey(id), "1");
    else globalThis.localStorage?.removeItem(helpfulKey(id));
  } catch {
    // storage blocked: the toggle still works for this page view
  }
}

// ------------------------------------------------------------------ the bar

/**
 * Render the actions bar and the follow-up chips into `el`.
 *
 * opts:
 *   id          key of this message (Helpful is stored under "ss.helpful.<id>")
 *   text        what Copy writes (and what a chat's Download report saves)
 *   spoken      what Read aloud reads (default: plainText(text))
 *   reportUrl   a staged check's report; Download report links to it (else saves `text` as .md)
 *   filename    name for the saved .md
 *   title       the share title
 *   onDelete    async () => void; Delete check appears only when this is given (chats)
 *   followUps   chip labels, onFollowUp(label) runs when one is chosen
 */
export function messageActions(el, opts = {}) {
  if (!el || el.dataset.mounted) return;
  el.dataset.mounted = "1";
  const {
    id = "message", text = "", spoken, reportUrl = null, filename = "scamshield-report.md",
    title = "ScamShield check", onDelete = null, followUps = [], onFollowUp = () => {},
  } = opts;

  const download = reportUrl
    ? `<a role="menuitem" class="mi" href="${esc(reportUrl)}" download>${icon("book")}Download report</a>`
    : `<button type="button" role="menuitem" class="mi" data-a="download">${icon("book")}Download report</button>`;
  const del = onDelete
    ? `<button type="button" role="menuitem" class="mi danger" data-a="delete">${icon("x")}Delete check</button>`
    : "";
  const chips = followUps.length
    ? `<div class="follow" role="group" aria-label="Suggested follow-ups">${followUps.map((label, i) =>
      `<button type="button" class="reply" data-follow="${i}">${esc(label)}</button>`).join("")}</div>`
    : "";

  el.innerHTML =
    '<div class="acts" role="group" aria-label="Message actions">' +
    `<button type="button" class="lab" data-a="speak"${canSpeak() ? "" : " hidden"}>${icon("speak")}<span>Read aloud</span></button>` +
    `<button type="button" class="lab" data-a="share">${icon("share")}Share with family</button>` +
    `<button type="button" class="icon-btn" data-a="copy" aria-label="Copy answer">${icon("copy")}</button>` +
    `<button type="button" class="icon-btn" data-a="helpful" aria-label="This was helpful" aria-pressed="false">${icon("up2")}</button>` +
    `<span class="more"><button type="button" class="icon-btn" data-a="more" aria-label="More options" aria-haspopup="menu" aria-expanded="false">${icon("dots")}</button>` +
    `<div class="menu" role="menu" aria-label="More options" hidden>${download}${del}</div></span>` +
    '<span class="act-note" role="status"></span></div>' + chips;

  const $ = (sel) => el.querySelector(sel);
  const note = $(".act-note");
  let noteTimer = null;
  const say = (message) => {
    note.textContent = message;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { note.textContent = ""; }, NOTE_MS);
  };

  // Helpful: a plain toggle, remembered on this device only
  const helpful = $('[data-a="helpful"]');
  helpful.setAttribute("aria-pressed", String(readHelpful(id)));
  helpful.addEventListener("click", () => {
    const on = helpful.getAttribute("aria-pressed") !== "true";
    helpful.setAttribute("aria-pressed", String(on));
    writeHelpful(id, on);
  });

  $('[data-a="copy"]').addEventListener("click", async () => {
    say((await copyText(text)) ? "Copied" : "Couldn't copy. Select the text and copy it instead.");
  });

  // Share with family: the device's share sheet, else the link on the clipboard
  $('[data-a="share"]').addEventListener("click", async () => {
    const url = location.href;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, text: plainText(spoken ?? text).slice(0, 280), url });
      } catch (err) {
        if (err?.name !== "AbortError") say("Couldn't open sharing.");
      }
      return;
    }
    say((await copyText(url)) ? "Link copied" : "Couldn't copy the link.");
  });

  // Read aloud toggles between reading and stopping
  const speak = $('[data-a="speak"]');
  const speakLabel = speak.querySelector("span");
  const stopped = () => {
    speakLabel.textContent = "Read aloud";
    if (speaking === stop) speaking = null;
  };
  const stop = () => {
    globalThis.speechSynthesis?.cancel();
    stopped();
  };
  speak.addEventListener("click", () => {
    if (!canSpeak()) return;
    if (speaking === stop) {
      stop();
      return;
    }
    if (speaking) speaking();
    globalThis.speechSynthesis.cancel();
    const utterance = new globalThis.SpeechSynthesisUtterance(spoken ?? plainText(text));
    utterance.onend = stopped;
    utterance.onerror = stopped;
    speaking = stop;
    speakLabel.textContent = "Stop reading";
    globalThis.speechSynthesis.speak(utterance);
  });

  // More: a small menu (Escape and Tab close it, arrows move)
  const more = $('[data-a="more"]');
  const menu = $(".menu");
  const items = () => [...menu.querySelectorAll('[role="menuitem"]')];
  const onOutside = (e) => {
    if (!menu.parentElement.contains(e.target)) closeMenu(false);
  };
  function closeMenu(restoreFocus) {
    if (menu.hidden) return;
    menu.hidden = true;
    more.setAttribute("aria-expanded", "false");
    document.removeEventListener("click", onOutside, true);
    if (restoreFocus) more.focus();
  }
  function openMenu() {
    menu.hidden = false;
    // open towards the right; flip to the left when that would leave the screen
    menu.classList.remove("flip");
    if (menu.getBoundingClientRect().right > document.documentElement.clientWidth - 8) menu.classList.add("flip");
    more.setAttribute("aria-expanded", "true");
    document.addEventListener("click", onOutside, true);
    items()[0]?.focus();
  }
  more.addEventListener("click", () => (menu.hidden ? openMenu() : closeMenu(true)));
  menu.addEventListener("keydown", (e) => {
    const list = items();
    const at = list.indexOf(document.activeElement);
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeMenu(true);
    } else if (e.key === "Tab") {
      closeMenu(false);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      list[(at + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length]?.focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      list[e.key === "Home" ? 0 : list.length - 1]?.focus();
    }
  });
  menu.addEventListener("click", async (e) => {
    const item = e.target.closest('[role="menuitem"]');
    if (!item) return;
    const act = item.dataset.a;
    closeMenu(act !== "delete");
    if (act === "download") downloadMarkdown(cleanMarkdown(text), filename);
    if (act === "delete") {
      if (!globalThis.confirm(DELETE_CONFIRM)) {
        more.focus();
        return;
      }
      try {
        await onDelete();
      } catch (err) {
        say(`Couldn't delete this check: ${err?.message || "please try again"}`);
      }
    }
  });

  el.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-follow]");
    if (chip) onFollowUp(followUps[Number(chip.dataset.follow)]);
  });
}
