import { test } from "node:test";
import assert from "node:assert/strict";
import { evidenceCards, todoList, sourcePills, citeChips } from "../../static/app/sections-view.js";

const count = (html, needle) => html.split(needle).length - 1;
const NONE_FOR = "We looked for signs in its favor and found none.";

test("evidenceCards: against and for as two equal-weight cards", () => {
  const html = evidenceCards({ against: ["a1", "a2"], for: ["f1"] });
  assert.match(html, /^<div class="ev">/);
  assert.equal(count(html, "<section"), 2);
  assert.ok(html.includes("What counts against it"));
  assert.ok(html.includes("What counts for it"));
  assert.equal(count(html, "<li>"), 3);
});

test("evidenceCards: both cards share one structure (equal weight)", () => {
  const html = evidenceCards({ against: ["x"], for: ["x"] });
  const [against, pro] = html.match(/<section class="ev-(?:against|for)">.*?<\/section>/gs);
  const shape = (s) => s
    .replace(/<svg.*?<\/svg>/s, "")
    .replace(/ev-(against|for)/, "ev-X")
    .replace(/What counts (against|for) it/, "H");
  assert.equal(shape(against), shape(pro));
});

test("evidenceCards: an empty 'for' card reads the spec sentence and is never dropped", () => {
  const html = evidenceCards({ against: ["a"], for: [] });
  assert.ok(html.includes(NONE_FOR));
  assert.ok(html.includes("What counts for it"));
  assert.equal(count(html, "<section"), 2);
});

test("evidenceCards: an empty 'against' card is kept too, with the mirror sentence", () => {
  const html = evidenceCards({ against: [], for: ["f"] });
  assert.ok(html.includes("What counts against it"));
  assert.ok(html.includes("We looked for warning signs and found none."));
  assert.ok(!html.includes(NONE_FOR));
  assert.equal(count(html, "<section"), 2);
});

test("evidenceCards: no evidence at all yields nothing, so the caller can show the full report", () => {
  assert.equal(evidenceCards({ against: [], for: [] }), "");
  assert.equal(evidenceCards({}), "");
  assert.equal(evidenceCards(null), "");
  assert.equal(evidenceCards(undefined), "");
});

test("evidenceCards: items are escaped, and [n] becomes a citation chip", () => {
  const html = evidenceCards({
    against: ["Registered 9 days ago [1] <script>alert(1)</script>"],
    for: ["Has HTTPS [2][3]"],
  });
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(!html.includes("<script"));
  assert.ok(html.includes('<a class="cite" href="#src-1">1</a>'));
  assert.ok(html.includes('<a class="cite" href="#src-2">2</a><a class="cite" href="#src-3">3</a>'));
});

test("evidenceCards: narrow stacks the cards, and junk items are skipped", () => {
  assert.match(evidenceCards({ against: ["a"], for: ["b"] }, { narrow: true }), /^<div class="ev narrow">/);
  const html = evidenceCards({ against: ["a", "", "  ", null, 7], for: ["b"] });
  assert.equal(count(html, "<li>"), 2);
});

test("evidenceCards: the section icons are decorative and carry no verdict wording", () => {
  const html = evidenceCards({ against: ["a"], for: ["b"] });
  assert.equal(count(html, 'aria-hidden="true"'), 2);
  assert.doesNotMatch(html, /legit|safe|verified/i);
});

test("todoList: a numbered 'What to do now' list", () => {
  const html = todoList({ todo: ["Don't pay.", "Call your bank [1]."] });
  assert.match(html, /^<div class="todo"><h4>What to do now<\/h4><ol>/);
  assert.equal(count(html, "<li>"), 2);
  assert.ok(html.includes("Don&#39;t pay."));
  assert.ok(html.includes('<a class="cite" href="#src-1">1</a>'));
});

test("todoList: nothing to do renders nothing, and items are escaped", () => {
  assert.equal(todoList({ todo: [] }), "");
  assert.equal(todoList({}), "");
  assert.equal(todoList(null), "");
  assert.ok(todoList({ todo: ["<b>x</b>"] }).includes("&lt;b&gt;x&lt;/b&gt;"));
});

test("sourcePills: numbered pills, links open safely, ids match the citation chips", () => {
  const html = sourcePills({
    sources: [
      { n: 1, title: "Domain record (WHOIS)", url: "https://who.is/whois/example.shop" },
      { n: 2, title: "FTC consumer alert", url: null },
    ],
  });
  assert.match(html, /^<div class="srcs" role="group" aria-label="Sources">/);
  assert.ok(html.includes(
    '<a class="src" id="src-1" href="https://who.is/whois/example.shop" target="_blank" rel="noopener noreferrer"><b>1</b>Domain record (WHOIS)</a>',
  ));
  assert.ok(html.includes('<span class="src" id="src-2"><b>2</b>FTC consumer alert</span>'));
  assert.ok(citeChips("[2]").includes('href="#src-2"'));
});

test("sourcePills: only http(s) URLs become links, and titles and URLs are escaped", () => {
  const html = sourcePills({
    sources: [
      { n: 1, title: "<img src=x onerror=alert(1)>", url: "javascript:alert(1)" },
      { n: 2, title: "Quote", url: 'https://example.com/?a=1&b="2"' },
      { n: 3, title: "Data", url: "data:text/html,<script>" },
    ],
  });
  assert.ok(!html.includes("<img"));
  assert.ok(html.includes("&lt;img"));
  assert.ok(!html.includes("javascript:"));
  assert.ok(!html.includes("data:text"));
  assert.ok(html.includes('href="https://example.com/?a=1&amp;b=&quot;2&quot;"'));
  assert.equal(count(html, "<a "), 1);
  assert.equal(count(html, '<span class="src"'), 2);
});

test("sourcePills: nothing to show renders nothing; a missing n or title falls back", () => {
  assert.equal(sourcePills({ sources: [] }), "");
  assert.equal(sourcePills({}), "");
  assert.equal(sourcePills(null), "");
  const html = sourcePills({
    sources: [{ title: "No number", url: null }, { n: 5, url: "https://example.com/x" }],
  });
  assert.ok(html.includes('id="src-1"') && html.includes("No number"));
  assert.ok(html.includes('id="src-5"') && html.includes(">https://example.com/x<"));
});

test("sourcePills and citeChips can share a custom id prefix", () => {
  assert.ok(sourcePills({ sources: [{ n: 1, title: "t", url: null }] }, { prefix: "panel-src" }).includes('id="panel-src-1"'));
  assert.equal(citeChips("x [1]", { prefix: "panel-src" }), 'x <a class="cite" href="#panel-src-1">1</a>');
});

test("citeChips turns [n] into a citation link after escaping", () => {
  assert.equal(citeChips("Registered 9 days ago [1]"), 'Registered 9 days ago <a class="cite" href="#src-1">1</a>');
  assert.equal(
    citeChips("a [1] b [12]"),
    'a <a class="cite" href="#src-1">1</a> b <a class="cite" href="#src-12">12</a>',
  );
});

test("citeChips leaves other brackets alone and escapes the rest", () => {
  assert.equal(citeChips("[abc] [0] [2024] [] [1.5]"), "[abc] [0] [2024] [] [1.5]");
  assert.equal(citeChips("<b>[1]</b>"), '&lt;b&gt;<a class="cite" href="#src-1">1</a>&lt;/b&gt;');
  assert.equal(citeChips(null), "");
  assert.equal(citeChips(undefined), "");
});
