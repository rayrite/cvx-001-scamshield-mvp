// Render the structured sections of a final report (app/report_sections.py):
//   {against:[str], for:[str], todo:[str], sources:[{n,title,url|null}], rest:str}
// Items are inline markdown from the model. These modules do not render markdown: text
// is escaped, and only `[n]` markers are turned into citation chips (after escaping).
// `rest` (the unmatched report text) is rendered by the caller, sanitized.

import { esc, icon } from "./glyphs.js";

const NONE_FOR = "We looked for signs in its favor and found none.";
const NONE_AGAINST = "We looked for warning signs and found none.";

const items = (list) =>
  Array.isArray(list) ? list.filter((s) => typeof s === "string" && s.trim()) : [];

/**
 * Escape `text`, then turn each `[n]` marker into `<a class="cite" href="#src-n">n</a>`.
 * `prefix` is the id prefix of the matching source pills ("src" by default).
 */
export function citeChips(text, { prefix = "src" } = {}) {
  return esc(text).replace(
    /\[([1-9]\d{0,2})\]/g,
    (_, n) => `<a class="cite" href="#${esc(prefix)}-${n}">${n}</a>`,
  );
}

const list = (tag, entries, opts) =>
  `<${tag}>${entries.map((e) => `<li>${citeChips(e, opts)}</li>`).join("")}</${tag}>`;

/**
 * "What counts against it" and "What counts for it" as two equal-weight cards. A side
 * with no items keeps its card and says so; with no evidence on either side nothing is
 * rendered, so the caller can open the full report instead.
 */
export function evidenceCards(sections, { narrow = false, prefix } = {}) {
  const against = items(sections?.against);
  const pro = items(sections?.for);
  if (!against.length && !pro.length) return "";
  const card = (cls, ico, title, entries, none) =>
    `<section class="ev-${cls}"><h4>${icon(ico, "", "dot-s")}${title}</h4>` +
    `${entries.length ? list("ul", entries, { prefix }) : `<p class="none">${none}</p>`}</section>`;
  return `<div class="ev${narrow ? " narrow" : ""}">` +
    card("against", "warn", "What counts against it", against, NONE_AGAINST) +
    card("for", "done", "What counts for it", pro, NONE_FOR) + "</div>";
}

/** The numbered "What to do now" list, or nothing when the report had none. */
export function todoList(sections, { prefix } = {}) {
  const todo = items(sections?.todo);
  return todo.length ? `<div class="todo"><h4>What to do now</h4>${list("ol", todo, { prefix })}</div>` : "";
}

const isHttp = (url) => typeof url === "string" && /^https?:\/\/\S+$/i.test(url);

/**
 * Source pills. A pill is a link only for an http(s) URL; otherwise a plain pill. Each
 * carries `id="<prefix>-n"` so citation chips can jump to it.
 */
export function sourcePills(sections, { prefix = "src" } = {}) {
  const sources = Array.isArray(sections?.sources) ? sections.sources.filter((s) => s && typeof s === "object") : [];
  if (!sources.length) return "";
  const pills = sources.map((s, i) => {
    const n = Number.isInteger(s.n) && s.n > 0 ? s.n : i + 1;
    const url = isHttp(s.url) ? s.url : null;
    const title = esc(typeof s.title === "string" && s.title.trim() ? s.title : url ?? `Source ${n}`);
    const id = `${esc(prefix)}-${n}`;
    return url
      ? `<a class="src" id="${id}" href="${esc(url)}" target="_blank" rel="noopener noreferrer"><b>${n}</b>${title}</a>`
      : `<span class="src" id="${id}"><b>${n}</b>${title}</span>`;
  });
  return `<div class="srcs" role="group" aria-label="Sources">${pills.join("")}</div>`;
}
