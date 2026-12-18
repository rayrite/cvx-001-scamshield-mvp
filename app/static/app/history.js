// The history list in the drawer / sidebar (spec 4.6).
//
// Items come from GET /api/history: {kind: "check"|"chat", id, title, created, status,
// indicators|null}. They are grouped Today / Yesterday / Previous 7 days / Older. Each row
// shows the verdict glyph (a spinner while a check runs), the title, a second line and, for
// a finished item whose ripeness is High, a "Re-check" badge.
//
// The pure parts (groupOf, secondLine, wantsRecheck, groupItems) take no DOM and are
// unit-tested in tests/js/history.test.mjs.

import { esc, icon, verdictGlyph, BANDS } from "./glyphs.js";

export const GROUPS = ["Today", "Yesterday", "Previous 7 days", "Older"];

const LEVEL_WORD = { low: "Low", medium: "Medium", high: "High" };
const levelWord = (lvl) => LEVEL_WORD[lvl] ?? "Not reported";
const DAY_MS = 86_400_000;

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** Which group a `created` timestamp belongs to, by calendar day in the viewer's time zone. */
export function groupOf(created, now = new Date()) {
  const t = Date.parse(created ?? "");
  if (!Number.isFinite(t)) return "Older";
  const days = Math.round((startOfDay(now) - startOfDay(new Date(t))) / DAY_MS);
  if (days <= 0) return "Today";          // a clock a little ahead of the server counts as today
  if (days === 1) return "Yesterday";
  if (days <= 7) return "Previous 7 days";
  return "Older";
}

/** The running or waiting states of a check; chats are always finished. */
const isRunning = (item) => item.status === "queued" || item.status === "running";

/**
 * The line under the title (spec 4.6): "Sure: High · Dig more: Low" once finished,
 * "Checking… sure so far: Low" while running, "Waiting for your call" at a gate. A level
 * the server did not report reads "Not reported".
 */
export function secondLine(item) {
  const ind = item?.indicators ?? null;
  const sure = levelWord(ind?.confidence?.level);
  if (isRunning(item)) return `Checking… sure so far: ${sure}`;
  if (item?.status === "awaiting_gate") return "Waiting for your call";
  if (item?.status === "error") return "Didn't finish";
  if (item?.status === "stopped") return "Stopped";
  return `Sure: ${sure} · Dig more: ${levelWord(ind?.ripeness?.level)}`;
}

/** A finished item whose ripeness is High: new information is likely, so offer a re-check. */
export function wantsRecheck(item) {
  return item?.status === "done" && item?.indicators?.ripeness?.level === "high";
}

/** Items (already newest first) as [[group, items]] in group order, empty groups left out. */
export function groupItems(items, now = new Date()) {
  const by = new Map(GROUPS.map((g) => [g, []]));
  for (const item of items) by.get(groupOf(item.created, now)).push(item);
  return GROUPS.filter((g) => by.get(g).length).map((g) => [g, by.get(g)]);
}

/** A quoted follow-up chat starts with "> "; the list shows the words, not the marker. */
const titleOf = (item) => String(item.title ?? "").replace(/^(\s*>\s*)+/, "").trim() || "Untitled check";

// The words next to the glyph (the second line) say what it means, so the spinner is decorative.
function glyphFor(item) {
  if (isRunning(item)) return icon("run", "", "dot-s");
  const band = Object.hasOwn(BANDS, item.indicators?.verdict?.band) ? item.indicators.verdict.band : null;
  return verdictGlyph(band, "gl dot-s", band ? {} : { label: "No verdict reported" });
}

function rowHtml(item, activeId) {
  const on = item.id === activeId ? ' aria-current="page"' : "";
  const badge = wantsRecheck(item)
    ? '<span class="rechk" title="Worth digging more: new information is likely">Re-check</span>'
    : "";
  return `<button type="button" class="sb-item" data-kind="${esc(item.kind)}" data-id="${esc(item.id)}"${on}>` +
    `<span class="st">${glyphFor(item)}</span>` +
    `<span class="tw"><span class="t">${esc(titleOf(item))}</span><span class="t2">${esc(secondLine(item))}</span></span>` +
    `${badge}</button>`;
}

/**
 * Render the list into `listEl`. `activeId` marks the open conversation (aria-current).
 * The search filter that is active on `listEl` (filterHistory) is applied to the new rows.
 */
export function renderHistory(listEl, items, { activeId, now = new Date() } = {}) {
  if (!items.length) {
    listEl.innerHTML = '<p class="sb-none">No checks yet.</p>';
    return;
  }
  listEl.innerHTML = groupItems(items, now).map(([group, rows], i) =>
    `<div class="hist-g" role="group" aria-labelledby="hist-h-${i}"><div class="sb-h" id="hist-h-${i}">${group}</div>` +
    `${rows.map((item) => rowHtml(item, activeId)).join("")}</div>`).join("") +
    '<p class="sb-none" data-no-match hidden>No past checks match.</p>';
  filterHistory(listEl, listEl.dataset.query ?? "");
}

/** Hide rows that do not contain `query` (case-insensitive), and groups left empty. */
export function filterHistory(listEl, query) {
  const q = String(query ?? "").trim().toLowerCase();
  listEl.dataset.query = q;
  let shown = 0;
  for (const group of listEl.querySelectorAll(".hist-g")) {
    let any = false;
    for (const row of group.querySelectorAll(".sb-item")) {
      row.hidden = q !== "" && !row.textContent.toLowerCase().includes(q);
      any ||= !row.hidden;
    }
    group.hidden = !any;
    shown += any ? 1 : 0;
  }
  const none = listEl.querySelector("[data-no-match]");
  if (none) none.hidden = shown > 0 || q === "";
}
