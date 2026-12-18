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
    '<a class="src" id="src-1" href="https://who.is/whois/example.shop" target="_blank" rel="noopener noreferrer">' +
    '<b aria-hidden="true">1</b><span class="sr">1. </span>Domain record (WHOIS)<span class="sr"> (opens in a new tab)</span></a>',
  ));
  assert.ok(html.includes('<span class="src" id="src-2"><b aria-hidden="true">2</b><span class="sr">2. </span>FTC consumer alert</span>'));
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

// ---------------------------------------------------------------- inline markdown (R8)

const A = (href, label) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;
const CITE = (n) => `<a class="cite" href="#src-${n}">${n}</a>`;

test("citeChips renders **bold**, *italic* and `code`", () => {
  assert.equal(citeChips("a **bold** b"), "a <strong>bold</strong> b");
  assert.equal(citeChips("a *italic* b"), "a <em>italic</em> b");
  assert.equal(citeChips("a `code` b"), "a <code>code</code> b");
  assert.equal(citeChips("**one** and **two**"), "<strong>one</strong> and <strong>two</strong>");
  assert.equal(citeChips("***both***"), "<em><strong>both</strong></em>");
  assert.equal(citeChips("**a *b* c**"), "<strong>a <em>b</em> c</strong>");
});

test("citeChips leaves unmatched or spaced asterisks and backticks literal", () => {
  for (const text of ["5 * 3 * 2", "**unclosed", "a*b", "** spaced **", "lone ` tick", "*"]) {
    assert.equal(citeChips(text), text, text);
  }
});

test("citeChips: the R8 example, bold then a numbered link then a citation", () => {
  assert.equal(
    citeChips("**Domain age** [1](https://who.is/x?a=1&b=2) and [2]"),
    `<strong>Domain age</strong> ${A("https://who.is/x?a=1&amp;b=2", "1")} and ${CITE(2)}`,
  );
});

test("citeChips: http(s) links become safe anchors", () => {
  assert.equal(citeChips("see [who.is](https://who.is/x?a=1&b=2)"), `see ${A("https://who.is/x?a=1&amp;b=2", "who.is")}`);
  assert.equal(citeChips("[a](HTTP://A.B)"), A("HTTP://A.B", "a"));
  assert.equal(citeChips("[a](https://en.wikipedia.org/wiki/Foo_(bar))"), A("https://en.wikipedia.org/wiki/Foo_(bar)", "a"));
  assert.equal(citeChips('[a](https://a.b "A title")'), A("https://a.b", "a"));
  assert.equal(citeChips("[](https://a.b)"), A("https://a.b", "https://a.b"));
  assert.equal(citeChips("[**bold** link](https://a.b)"), A("https://a.b", "<strong>bold</strong> link"));
});

test("citeChips: a link labelled with a number is a link, not a citation chip", () => {
  const html = citeChips("[1](https://who.is/x) [2]");
  assert.equal(html, `${A("https://who.is/x", "1")} ${CITE(2)}`);
  assert.ok(!html.includes("(https"), "no stray URL text after the link");
});

test("citeChips: links that are not http(s) show their text and nothing else", () => {
  for (const url of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<script>alert(1)</script>",
    "vbscript:x", "//evil.example/x", "ftp://a.b", "/relative", "&#x6A;avascript:alert(1)"]) {
    const html = citeChips(`[click me](${url})`);
    assert.equal(html, "click me", url);
  }
});

test("citeChips: XSS inside a link label or URL stays inert", () => {
  const label = citeChips("[<img src=x onerror=1>](https://a.b)");
  assert.ok(!label.includes("<img"));
  assert.equal(label, A("https://a.b", "&lt;img src=x onerror=1&gt;"));

  const quote = citeChips('[x](https://a.b/"onmouseover="alert(1))');
  assert.equal(quote, A("https://a.b/&quot;onmouseover=&quot;alert(1)", "x"));
  assert.equal((quote.match(/"/g) ?? []).length, 6, "only the three attributes' own quotes survive");

  const tags = citeChips("**<script>alert(1)</script>** `<b>` [<b>](https://a.b)");
  assert.ok(!/<script|<b>/.test(tags));
});

test("citeChips: code spans keep their content literal", () => {
  assert.equal(citeChips("`**not bold** [1] [a](https://a.b)`"), "<code>**not bold** [1] [a](https://a.b)</code>");
  assert.equal(citeChips("`<b>x</b>`"), "<code>&lt;b&gt;x&lt;/b&gt;</code>");
});

test("citeChips: citations still work around bold, but never inside a link, label, URL or code", () => {
  assert.equal(citeChips("**Registered 9 days ago [1]**"), `<strong>Registered 9 days ago ${CITE(1)}</strong>`);
  assert.equal(citeChips("[x](https://a.b/[1]) `[2]` [3]"), `${A("https://a.b/[1]", "x")} <code>[2]</code> ${CITE(3)}`);
});

test("citeChips: emphasis characters inside a URL are not formatting", () => {
  assert.equal(citeChips("[x](https://a.b/a*b*c)"), A("https://a.b/a*b*c", "x"));
  assert.equal(citeChips("[x](https://a.b/a__b__c)"), A("https://a.b/a__b__c", "x"));
});

test("citeChips: a code span or token cannot be forged from the input", () => {
  assert.equal(citeChips("a\u00000\u0000 `x`"), "a0 <code>x</code>");
  assert.equal(citeChips("\u00009\u0000"), "9");
  assert.doesNotThrow(() => citeChips("\u0000\u0000\u00001\u0000"));
});

test("citeChips: custom prefix reaches the chips but not links", () => {
  assert.equal(citeChips("[1](https://a.b) [2]", { prefix: "p" }), `${A("https://a.b", "1")} <a class="cite" href="#p-2">2</a>`);
});

test("every section item (against, for, todo) goes through the inline renderer", () => {
  const html = evidenceCards({ against: ["**Hidden owner** [1]"], for: ["Has [HTTPS](https://a.b) and `TLS`"] });
  assert.ok(html.includes(`<li><strong>Hidden owner</strong> ${CITE(1)}</li>`));
  assert.ok(html.includes(`<li>Has ${A("https://a.b", "HTTPS")} and <code>TLS</code></li>`));
  const todo = todoList({ todo: ["**Don't pay.**", "Report it at [reportfraud.ftc.gov](https://reportfraud.ftc.gov) [2]"] });
  assert.ok(todo.includes("<li><strong>Don&#39;t pay.</strong></li>"));
  assert.ok(todo.includes(`${A("https://reportfraud.ftc.gov", "reportfraud.ftc.gov")} ${CITE(2)}`));
});

test("source pills keep their own rendering: no inline markdown in titles", () => {
  const html = sourcePills({ sources: [{ n: 1, title: "**Raw** `title` [x](https://a.b)", url: null }] });
  assert.ok(html.includes('<b aria-hidden="true">1</b><span class="sr">1. </span>**Raw** `title` [x](https://a.b)</span>'));
  assert.ok(!html.includes("<strong>") && !html.includes("<code>"));
});
