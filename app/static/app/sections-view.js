// Render the structured sections of a final report (app/report_sections.py):
//   {against:[str], for:[str], todo:[str], sources:[{n,title,url|null}], rest:str}
// Items are inline markdown from the model. citeChips renders the inline subset only
// (`code`, **bold**, *italic*, [text](http(s) url), [n] citations) and escapes everything
// else; sources keep their own pill rendering. `rest` (the unmatched report text) is
// rendered by the caller, sanitized.

import { esc, icon } from "./glyphs.js";

export const NONE_FOR = "We looked for signs in its favor and found none.";
export const NONE_AGAINST = "We looked for warning signs and found none.";

const items = (list) =>
  Array.isArray(list) ? list.filter((s) => typeof s === "string" && s.trim()) : [];

// Spans that are already rendered are parked behind a NUL-delimited token so that later
// passes (emphasis, citations) cannot touch their markup. NULs are stripped from the
// input first, so a token can only have been made here.
const NUL = "\u0000";
const CODE = /`([^`\n]+)`/g;
// [label](url) where url may hold one level of balanced parens and an optional "title".
// Runs on already-escaped text, so quotes in the title are &quot;.
const LINK = /\[([^\]]*)\]\(((?:[^\s()]|\([^\s()]*\))+)(?:\s+&quot;.*?&quot;)?\)/g;
const BOLD = /\*\*([^\s*](?:.*?[^\s*])?)\*\*/g;
const ITALIC = /\*([^\s*](?:[^*]*?[^\s*])?)\*/g;
const CITE = /\[([1-9]\d{0,2})\]/g;
const HTTP = /^https?:\/\//i;

const emphasis = (s) => s.replace(BOLD, "<strong>$1</strong>").replace(ITALIC, "<em>$1</em>");

/**
 * Render one report item (escaped inline markdown) to HTML. Order matters: code spans
 * first (their content stays literal), then links (only http(s) become anchors, with
 * target="_blank" rel="noopener noreferrer"; any other link shows just its text), then
 * bold and italic, and last the `[n]` citation chips, which therefore never fire inside
 * a link label, a URL or a code span (`[1](https://...)` is a link, not a chip).
 * `prefix` is the id prefix of the matching source pills ("src" by default).
 */
export function citeChips(text, { prefix = "src" } = {}) {
  const parked = [];
  const park = (html) => `${NUL}${parked.push(html) - 1}${NUL}`;
  const unpark = (s) => s.replace(/\u0000(\d+)\u0000/g, (_, i) => unpark(parked[i]));

  let s = esc(text).replaceAll(NUL, "");
  s = s.replace(CODE, (_, code) => park(`<code>${code}</code>`));
  s = s.replace(LINK, (_, label, url) => {
    const shown = label.trim() ? emphasis(label) : url;
    const safe = HTTP.test(url) && !url.includes(NUL);
    return park(safe ? `<a href="${url}" target="_blank" rel="noopener noreferrer">${shown}</a>` : shown);
  });
  s = emphasis(s);
  s = s.replace(CITE, (_, n) => `<a class="cite" href="#${esc(prefix)}-${n}">${n}</a>`);
  return unpark(s);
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

const NEW_TAB = '<span class="sr"> (opens in a new tab)</span>';
const isHttp = (url) => typeof url === "string" && /^https?:\/\/\S+$/i.test(url);

/**
 * Source pills. A pill is a link only for an http(s) URL; otherwise a plain pill. Each
 * carries `id="<prefix>-n"` so citation chips can jump to it. A screen reader hears
 * "1. Title", and "(opens in a new tab)" on a link.
 */
export function sourcePills(sections, { prefix = "src" } = {}) {
  const sources = Array.isArray(sections?.sources) ? sections.sources.filter((s) => s && typeof s === "object") : [];
  if (!sources.length) return "";
  const pills = sources.map((s, i) => {
    const n = Number.isInteger(s.n) && s.n > 0 ? s.n : i + 1;
    const url = isHttp(s.url) ? s.url : null;
    const title = esc(typeof s.title === "string" && s.title.trim() ? s.title : url ?? `Source ${n}`);
    const id = `${esc(prefix)}-${n}`;
    // the visible number is a badge; the name reads "1. Title" (an inline separator after a
    // hidden-styled span would be spoken as "1 . Title")
    const num = `<b aria-hidden="true">${n}</b><span class="sr">${n}. </span>`;
    return url
      ? `<a class="src" id="${id}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${num}${title}${NEW_TAB}</a>`
      : `<span class="src" id="${id}">${num}${title}</span>`;
  });
  return `<div class="srcs" role="group" aria-label="Sources">${pills.join("")}</div>`;
}
