// The composer: an auto-growing textarea (1-8 rows), "Add screenshot" (up to 4 images,
// downscaled by app.js readImages when it loaded), the skill picker, the Worry picker
// (staged check only), the mic (Web Speech, hidden if unsupported) and the send button,
// which becomes Stop while a check runs. Enter sends, Shift+Enter adds a new line.

import { esc, icon } from "./glyphs.js";

const MAX_ROWS = 8;
const MAX_IMAGES = 4;
const MODE_ICON = { check: "store", "skill:recall-check": "recall", "skill:corpcheck": "bldg", "skill:product-dig": "box", followup: "msg" };
/** The picker entry an open quick chat shows ("Follow-up"); any quick:* mode maps to it. */
export const FOLLOW_UP = "followup";

// app.js (classic script) defines readImages; without it, read the files unshrunk.
async function readFiles(files, max) {
  if (typeof globalThis.readImages === "function") return globalThis.readImages(files, max);
  const out = [];
  for (const f of [...files].slice(0, max)) {
    out.push(await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = () => rej(r.error);
      r.readAsDataURL(f);
    }));
  }
  return out;
}

/**
 * Wire up the composer `form`. `onSend({text, images, mode, worry})` is called with the
 * trimmed text, the image data URLs, the selected mode and the worry (null unless the
 * mode is the staged "check"); the composer then clears, unless onSend returns false.
 * `onStop()` is called by the Stop button.
 */
export function mountComposer(form, { onSend = () => {}, onStop = () => {} } = {}) {
  const ta = form.querySelector("textarea");
  const modeSel = form.querySelector("#composer-mode");
  const worrySel = form.querySelector("#composer-worry");
  const worryChip = form.querySelector("#composer-worry-chip");
  const modeIco = form.querySelector(".pick-ico");
  const send = form.querySelector(".send");
  const mic = form.querySelector(".mic");
  const file = form.querySelector("input[type=file]");
  const attach = form.querySelector("[data-act=attach]");
  const thumbs = form.querySelector(".c-thumbs");
  let images = [];
  let running = false;

  function grow() {
    ta.style.height = "auto";
    const cs = getComputedStyle(ta);
    const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const max = parseFloat(cs.lineHeight) * MAX_ROWS + pad;
    const want = ta.scrollHeight;
    ta.style.height = `${Math.min(want, max)}px`;
    ta.style.overflowY = want > max ? "auto" : "hidden";
  }

  function setMode(mode) {
    const want = /^quick:/.test(mode ?? "") ? FOLLOW_UP : mode;
    if ([...modeSel.options].some((o) => o.value === want)) modeSel.value = want;
    worryChip.hidden = modeSel.value !== "check";
    modeIco.innerHTML = icon(MODE_ICON[modeSel.value] ?? "store");
  }

  function renderThumbs() {
    thumbs.hidden = images.length === 0;
    thumbs.innerHTML = images.map((src, i) =>
      `<span class="c-thumb"><img src="${esc(src)}" alt="Screenshot ${i + 1}">` +
      `<button type="button" class="icon-btn" data-remove="${i}" aria-label="Remove screenshot ${i + 1}">${icon("x")}</button></span>`).join("");
    attach.disabled = images.length >= MAX_IMAGES;
  }

  function clear() {
    ta.value = "";
    images = [];
    renderThumbs();
    grow();
  }

  function submit() {
    if (running) return;
    const text = ta.value.trim();
    if (!text && !images.length) {
      ta.focus();
      return;
    }
    const mode = modeSel.value;
    const result = onSend({ text, images: [...images], mode, worry: mode === "check" ? worrySel.value : null });
    if (result !== false) clear();
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (running) onStop();
    else submit();
  });
  ta.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.shiftKey || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    submit();
  });
  ta.addEventListener("input", grow);
  modeSel.addEventListener("change", () => setMode(modeSel.value));

  attach.addEventListener("click", () => file.click());
  file.addEventListener("change", async () => {
    const room = MAX_IMAGES - images.length;
    if (room > 0 && file.files.length) images = images.concat(await readFiles(file.files, room));
    file.value = "";
    renderThumbs();
  });
  thumbs.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-remove]");
    if (!btn) return;
    images.splice(Number(btn.dataset.remove), 1);
    renderThumbs();
    (thumbs.querySelector("[data-remove]") ?? ta).focus();
  });

  // Web Speech: append what was heard to the textarea; hidden when unsupported
  const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
  let listening = null;
  if (Recognition) {
    mic.hidden = false;
    mic.addEventListener("click", () => {
      if (listening) {
        listening.stop();
        return;
      }
      const rec = new Recognition();
      rec.lang = document.documentElement.lang || navigator.language || "en-US";
      rec.interimResults = false;
      rec.onresult = (e) => {
        const heard = [...e.results].map((r) => r[0].transcript).join(" ").trim();
        if (heard) ta.value = ta.value ? `${ta.value.replace(/\s+$/, "")} ${heard}` : heard;
        grow();
      };
      rec.onend = () => {
        listening = null;
        mic.setAttribute("aria-pressed", "false");
      };
      try {
        rec.start();
        listening = rec;
        mic.setAttribute("aria-pressed", "true");
      } catch {
        listening = null;
      }
    });
  }

  setMode(modeSel.value);
  renderThumbs();
  grow();

  return {
    /**
     * While running, the send button is Stop (it calls onStop) and Enter does not send.
     * `canStop: false` disables Stop and shows `title` as its tooltip (spec 4.2); `label`
     * is its accessible name (a chat that is waiting for an answer has nothing to stop).
     */
    setRunning(on, { canStop = true, title = "", label = "Stop the check" } = {}) {
      running = Boolean(on);
      send.classList.toggle("stop", running);
      send.setAttribute("aria-label", running ? label : "Send");
      send.innerHTML = icon(running ? "stop" : "up");
      send.disabled = running && !canStop;
      if (running && !canStop && title) send.title = title;
      else send.removeAttribute("title");
    },
    setMode,
    /** Focus the textarea with a new placeholder (e.g. "What should we look at?"). */
    focusWith(placeholder) {
      if (placeholder) ta.placeholder = placeholder;
      ta.focus();
    },
    /** Change the placeholder without moving focus. */
    setPlaceholder(placeholder) {
      ta.placeholder = placeholder;
    },
    /** Fill the textarea, select the mode (and worry), focus with the caret at the end. */
    prefill(text, mode, worry) {
      if (mode) setMode(mode);
      if (worry && [...worrySel.options].some((o) => o.value === worry)) worrySel.value = worry;
      ta.value = text ?? "";
      grow();
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
    },
  };
}
