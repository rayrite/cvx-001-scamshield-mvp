import { test } from "node:test";
import assert from "node:assert/strict";
import { panelParts, PANEL_POINTER, sheetButton } from "../../static/app/report-panel.js";

const count = (html, needle) => html.split(needle).length - 1;
const ids = (html) => [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);

const ind = (over = {}) => ({
  verdict: { band: "red", label: "x", rubric: "x" },
  confidence: { level: "high", basis: "Two official records agree." },
  ripeness: { level: "low", basis: "Settled.", score: 12 },
  final: false,
  recommend: "wrap",
  ...over,
});
const SECTIONS = {
  against: ["Domain is **3 days old** [1]"],
  for: [],
  todo: ["Do not pay."],
  sources: [{ n: 1, title: "FTC alert", url: "https://consumer.ftc.gov/x" }],
  rest: "",
};

test("checking: indicators so far with SO FAR on every card, no verdict yet", () => {
  const { summary } = panelParts({ phase: "checking", ind: null, sections: null });
  assert.ok(summary.includes("Indicators so far"));
  assert.equal(count(summary, 'class="ind"'), 3);
  assert.equal(count(summary, 'class="sofar"'), 3);
  assert.ok(summary.includes("Still forming"));
  assert.ok(!summary.includes("PRELIMINARY"));
  assert.ok(!summary.includes("Waiting on you"));
});

test("checking: found-so-far items come with their word and shape, and a placeholder when empty", () => {
  const empty = panelParts({ phase: "checking", ind: ind() }).summary;
  assert.ok(empty.includes("Nothing yet. Findings appear here as we check."));
  assert.ok(empty.includes("shimmer"));

  const { summary, evidence } = panelParts({
    phase: "checking",
    ind: ind(),
    sections: { against: ["a1", "a2", "a3", "a4"], for: ["f1"], todo: [], sources: [], rest: "" },
  });
  assert.equal(count(summary, 'class="find against"'), 3);                // the summary shows three
  assert.equal(count(evidence, 'class="find against"'), 4);               // the evidence tab shows all
  assert.ok(evidence.includes('class="find for"'));
  assert.ok(evidence.includes("Counts against it: "));
  assert.ok(evidence.includes("Counts for it: "));
  assert.ok(!evidence.includes("We looked for signs in its favor"));      // never claims the search is over
});

test("gate: PRELIMINARY verdict, cards, and what the user is asked", () => {
  const { summary } = panelParts({ phase: "gate", ind: ind() });
  assert.ok(summary.includes("PRELIMINARY"));
  assert.ok(summary.includes("Likely a scam"));
  assert.ok(summary.includes('data-band="red"'));
  assert.equal(count(summary, 'class="sofar"'), 3);
  assert.ok(summary.includes("Waiting on you"));
  assert.ok(summary.includes("No, wrap up now"));
});

test("gate: no band is still forming, never a guess", () => {
  const { summary } = panelParts({ phase: "gate", ind: ind({ verdict: { band: null } }) });
  assert.ok(summary.includes("Still forming"));
  assert.ok(summary.includes('data-band="none"'));
});

test("final: verdict, three finished cards, the separate-scores note and what to do", () => {
  const { summary } = panelParts({ phase: "final", ind: ind({ final: true }), sections: SECTIONS });
  assert.ok(!summary.includes("PRELIMINARY"));
  assert.equal(count(summary, 'class="ind"'), 3);
  assert.equal(count(summary, 'class="sofar"'), 0);
  assert.ok(summary.includes("These three are scored separately on purpose"));
  assert.ok(summary.includes("What to do now"));
  assert.ok(summary.includes("Do not pay."));
  assert.ok(summary.includes("Likely a scam"));
});

test("final: a card that moved since the call says so", () => {
  const { summary } = panelParts({
    phase: "final",
    ind: ind({ final: true, ripeness: { level: "low", basis: null, score: null } }),
    gateInd: ind({ ripeness: { level: "medium", basis: null, score: null } }),
    sections: SECTIONS,
  });
  assert.ok(summary.includes("Was <b>Medium</b> at your call"));
});

test("final: a null level reads Not reported", () => {
  const { summary } = panelParts({ phase: "final", ind: ind({ final: true, ripeness: { level: null } }), sections: SECTIONS });
  assert.ok(summary.includes("Not reported"));
});

test("final: no indicators at all is Not reported, not a guess", () => {
  const { summary } = panelParts({ phase: "final", ind: null, sections: null });
  assert.ok(summary.includes("Not reported"));
  assert.ok(!summary.includes("Likely a scam"));
});

test("final evidence: both cards, and the full report text the caller built", () => {
  const { evidence } = panelParts({ phase: "final", ind: ind({ final: true }), sections: SECTIONS, full: "<details class=\"full\">F</details>" });
  assert.ok(evidence.includes("What counts against it"));
  assert.ok(evidence.includes("We looked for signs in its favor and found none."));
  assert.ok(evidence.includes('<details class="full">F</details>'));
});

test("final evidence: a report with nothing at all says so", () => {
  const { evidence } = panelParts({ phase: "final", ind: ind({ final: true }), sections: null });
  assert.ok(evidence.includes("This report lists no evidence items."));
});

test("sources: the report's own pills win; stage sources are the fallback; empty says so", () => {
  const own = panelParts({ phase: "final", ind: ind({ final: true }), sections: SECTIONS, sources: [{ n: 1, title: "Other", url: null }] }).sources;
  assert.ok(own.includes("FTC alert"));
  assert.ok(!own.includes("Other"));

  const fallback = panelParts({
    phase: "final", ind: ind({ final: true }), sections: { ...SECTIONS, sources: [] },
    sources: [{ n: 1, title: "USPIS alert", url: "https://www.uspis.gov/x" }],
  }).sources;
  assert.ok(fallback.includes("USPIS alert"));

  assert.ok(panelParts({ phase: "final", sections: null }).sources.includes("This report lists no sources."));
  const sofar = panelParts({ phase: "checking", sections: null }).sources;
  assert.ok(sofar.includes("Sources so far"));
  assert.ok(sofar.includes("Nothing yet. Sources appear here as we read them."));
});

test("ids: pills and citations carry the host's prefix, so the panel and the sheet never collide", () => {
  const data = { phase: "final", ind: ind({ final: true }), sections: SECTIONS };
  const panel = panelParts({ ...data, idPrefix: "rp" });
  const sheet = panelParts({ ...data, idPrefix: "sheet" });
  const all = (p) => Object.values(p).join("");
  assert.deepEqual(ids(all(panel)), ["rp-src-1"]);
  assert.deepEqual(ids(all(sheet)), ["sheet-src-1"]);
  assert.ok(panel.evidence.includes('href="#rp-src-1"'));          // the citation chip points at its own pill
  assert.ok(sheet.evidence.includes('href="#sheet-src-1"'));
});

test("citations before the answer: dropped unless the data carries the source list they number", () => {
  const items = { against: ["Seen on a complaint board [2]"], for: [], todo: [], rest: "" };
  const without = panelParts({ phase: "gate", ind: ind(), sections: { ...items, sources: [] } }).evidence;
  assert.ok(!without.includes('class="cite"'));
  const withList = panelParts({ phase: "gate", ind: ind(), sections: { ...items, sources: [{ n: 2, title: "T", url: null }] } }).evidence;
  assert.ok(withList.includes('class="cite"'));
});

test("model text is escaped everywhere", () => {
  const bad = '<img src=x onerror="alert(1)">';
  const { summary, evidence, sources } = panelParts({
    phase: "final", ind: ind({ final: true, confidence: { level: "high", basis: bad } }),
    sections: { against: [bad], for: [bad], todo: [bad], sources: [{ n: 1, title: bad, url: null }], rest: "" },
  });
  for (const html of [summary, evidence, sources]) assert.ok(!html.includes("<img"), html);
});

test("phase defaults: final when the indicators say so, else checking", () => {
  assert.ok(panelParts({ ind: ind({ final: true }) }).summary.includes("What to do now") === false);   // no sections: no list
  assert.ok(!panelParts({ ind: ind({ final: true }) }).summary.includes("Indicators so far"));
  assert.ok(panelParts({ ind: ind() }).summary.includes("Indicators so far"));
});

test("the phone button and the thread pointer", () => {
  assert.match(sheetButton(), /<button type="button" class="sheet-btn" data-act="report-sheet">/);
  assert.ok(sheetButton().includes("View full report"));
  assert.ok(PANEL_POINTER.includes("report on the right"));
});
