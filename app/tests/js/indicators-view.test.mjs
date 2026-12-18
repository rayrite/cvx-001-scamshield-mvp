import { test } from "node:test";
import assert from "node:assert/strict";
import {
  indicatorCards, compactRow, gateCard, RIPE_COPY, DEFS, REC_COPY, SEPARATE_NOTE,
} from "../../static/app/indicators-view.js";

const BAND = {
  red: { label: "Likely a scam", rubric: "Scam pattern match" },
  orange: { label: "Several red flags", rubric: "Multiple red flags" },
  yellow: { label: "Be careful", rubric: "Caution" },
  green: { label: "No warning signs found", rubric: "No adverse findings" },
};

// The exact shape app/indicators.py sends (spec 5.1).
function ind({ band = "red", conf = "medium", ripe = "high", final = false, recommend, ...rest } = {}) {
  return {
    verdict: band ? { band, ...BAND[band] } : { band: null, label: null, rubric: null },
    confidence: { level: conf, basis: conf ? "Two independent records agree." : null },
    ripeness: { level: ripe, basis: ripe ? "Two open threads are left." : null, score: null },
    final,
    recommend: recommend ?? (ripe === "low" ? "wrap" : "dig"),
    ...rest,
  };
}

const count = (html, needle) => html.split(needle).length - 1;
const button = (html, label) => {
  const m = html.match(new RegExp(`<button[^>]*>${label}[\\s\\S]*?</button>`));
  assert.ok(m, `no button "${label}" in ${html}`);
  return m[0];
};

// ---------------------------------------------------------------- cards

test("indicatorCards at the gate: SO FAR three times and the confidence meter label", () => {
  const html = indicatorCards(ind(), { phase: "gate" });
  assert.equal(count(html, "SO FAR"), 3);
  assert.ok(html.includes('aria-label="Confidence Medium, 2 of 3"'));
  assert.ok(html.includes('aria-label="Ripeness High on a scale of Low, Medium, High"'));
  assert.match(html, /^<div class="inds">/);
});

test("indicatorCards labels each card with a plain question and the rubric term", () => {
  const html = indicatorCards(ind(), { phase: "final" });
  for (const [q, term] of [
    ["What we found", "verdict"], ["How sure we are", "confidence"], ["Worth digging more?", "ripeness"],
  ]) {
    assert.ok(html.includes(`${q} <span class="mono">${term}</span>`), q);
  }
  assert.equal(count(html, "What does this mean?"), 3);
});

test("the definitions are the spec section 8 copy, verbatim", () => {
  assert.deepEqual(DEFS, {
    verdict: "Our overall reading of the evidence. A snapshot, not a certificate.",
    confidence: "How well the evidence backs up the finding. High means several independent sources agree, including at least one official record. Low means thin or single-source evidence.",
    ripeness: "Whether more research would likely turn up something new. It is separate from how bad things look: a scam can be certain and settled, and a fine shop can still have loose ends.",
  });
  const html = indicatorCards(ind(), { phase: "final" });
  for (const d of Object.values(DEFS)) assert.ok(html.includes(d));
});

test("the ripeness headlines and short words are the spec copy", () => {
  assert.equal(RIPE_COPY.low.say, "No, it's settled");
  assert.equal(RIPE_COPY.medium.say, "Maybe, a loose end or two");
  assert.equal(RIPE_COPY.high.say, "Yes, likely to find more");
  assert.deepEqual(Object.values(RIPE_COPY).map((r) => r.short), ["settled", "loose ends", "more to find"]);
  for (const [lvl, word] of [["low", "Low"], ["medium", "Medium"], ["high", "High"]]) {
    const html = indicatorCards(ind({ ripe: lvl }), { phase: "final" });
    assert.ok(html.includes(RIPE_COPY[lvl].say), lvl);
    assert.ok(html.includes(`aria-label="Ripeness ${word} on a scale of Low, Medium, High"`));
  }
});

test("the confidence meter fills 1, 2 or 3 of 3 segments", () => {
  for (const [lvl, word, n] of [["low", "Low", 1], ["medium", "Medium", 2], ["high", "High", 3]]) {
    const html = indicatorCards(ind({ conf: lvl }), { phase: "final" });
    assert.ok(html.includes(`aria-label="Confidence ${word}, ${n} of 3"`));
    const meter = html.match(/<div class="meter"[^>]*>(.*?)<\/div>/s)[1];
    assert.equal(count(meter, '<i class="f"></i>'), n);
    assert.equal(count(meter, "<i"), 3);
  }
});

test("the ripeness scale marks the active step", () => {
  const html = indicatorCards(ind({ ripe: "medium" }), { phase: "final" });
  const scale = html.match(/<div class="rscale"[^>]*>(.*?)<\/div>/s)[1];
  assert.equal(scale, '<span>Low</span><span class="on">Medium</span><span>High</span>');
});

test("final phase: no SO FAR tags, and 'Was X at your call' when confidence moved", () => {
  const gateInd = ind({ conf: "medium", ripe: "high" });
  const html = indicatorCards(ind({ conf: "high", ripe: "high", final: true }), { phase: "final", gateInd });
  assert.equal(count(html, "SO FAR"), 0);
  assert.ok(html.includes("Was <b>Medium</b> at your call"));
  assert.equal(count(html, "at your call"), 1); // ripeness did not change
});

test("final phase: ripeness that moved shows its own 'Was' line", () => {
  const gateInd = ind({ conf: "high", ripe: "high" });
  const html = indicatorCards(ind({ conf: "high", ripe: "low", final: true }), { phase: "final", gateInd });
  assert.ok(html.includes("Was <b>High</b> at your call"));
  assert.equal(count(html, "at your call"), 1);
});

test("no 'Was' line unless final, unchanged, or either side is not reported", () => {
  const gateInd = ind({ conf: "medium" });
  assert.equal(count(indicatorCards(ind({ conf: "high" }), { phase: "gate", gateInd }), "at your call"), 0);
  assert.equal(count(indicatorCards(ind({ conf: "medium", final: true }), { phase: "final", gateInd }), "at your call"), 0);
  assert.equal(count(indicatorCards(ind({ conf: null, final: true }), { phase: "final", gateInd }), "at your call"), 0);
  assert.equal(
    count(indicatorCards(ind({ conf: "high", final: true }), { phase: "final", gateInd: ind({ conf: null }) }), "at your call"),
    0,
  );
  assert.equal(count(indicatorCards(ind({ final: true }), { phase: "final" }), "at your call"), 0);
});

test("null ripeness renders 'Not reported' with no scale", () => {
  const html = indicatorCards(ind({ ripe: null }), { phase: "final" });
  assert.ok(html.includes("Not reported"));
  assert.ok(!html.includes("rscale"));
  assert.ok(!html.includes("Ripeness"), "no ripeness aria-label either");
  assert.ok(html.includes('aria-label="Confidence Medium, 2 of 3"'), "the other cards are unaffected");
});

test("null confidence renders 'Not reported' with no meter or scale labels", () => {
  const html = indicatorCards(ind({ conf: null }), { phase: "final" });
  assert.ok(html.includes("Not reported"));
  assert.ok(!html.includes('class="meter"'));
  assert.ok(!html.includes("scale-l"));
  assert.ok(!html.includes("Confidence "));
});

test("null levels are never guessed, whatever the phase", () => {
  for (const phase of ["checking", "gate", "final"]) {
    const html = indicatorCards(ind({ conf: null, ripe: null }), { phase });
    assert.equal(count(html, "Not reported"), 2, phase);
    assert.ok(!html.includes("rscale") && !html.includes('class="meter"'));
  }
});

test("a null level keeps its card, its SO FAR tag and its definition", () => {
  const html = indicatorCards(ind({ conf: null, ripe: null }), { phase: "gate" });
  assert.equal(count(html, "SO FAR"), 3);
  assert.equal(count(html, "What does this mean?"), 3);
});

test("the score appears as a mono gauge label on the ripeness card only when reported", () => {
  const withScore = ind({ ripe: "medium" });
  withScore.ripeness.score = 58;
  assert.ok(indicatorCards(withScore, { phase: "final" }).includes('<span class="mono">ripeness · gauge 58/100</span>'));
  assert.ok(indicatorCards(ind({ ripe: "medium" }), { phase: "final" }).includes('<span class="mono">ripeness</span>'));
});

test("narrow stacks the cards", () => {
  assert.match(indicatorCards(ind(), { phase: "final", narrow: true }), /^<div class="inds narrow">/);
});

test("phase defaults from ind.final when omitted", () => {
  assert.equal(count(indicatorCards(ind({ final: true })), "SO FAR"), 0);
  assert.equal(count(indicatorCards(ind({ final: false })), "SO FAR"), 3);
});

test("verdict card: four bands, plain label, shape, and the band hook for CSS", () => {
  const shapes = { red: "octagon", orange: "triangle", yellow: "diamond", green: "circle" };
  for (const band of Object.keys(shapes)) {
    const html = indicatorCards(ind({ band }), { phase: "final" });
    const card = html.match(/<div class="ind"[^>]*data-kind="verdict"[^>]*>.*?<\/details><\/div>/s)[0];
    assert.ok(card.includes(BAND[band].label), band);
    assert.ok(card.includes(`data-band="${band}"`));
    assert.ok(card.includes(`data-shape="${shapes[band]}"`));
    assert.ok(!card.includes("Leaning"), "the final answer is not 'leaning'");
  }
});

test("verdict card before the final answer says it is leaning", () => {
  const html = indicatorCards(ind({ band: "orange" }), { phase: "gate" });
  assert.ok(html.includes('<span class="k">Leaning:</span> Several red flags'));
});

test("verdict card with no band: 'Still forming' while checking, 'Not reported' in the answer", () => {
  const forming = indicatorCards(ind({ band: null }), { phase: "checking" });
  assert.ok(forming.includes("Still forming"));
  assert.ok(forming.includes('data-shape="ring"'));
  const final = indicatorCards(ind({ band: null, final: true }), { phase: "final" });
  assert.ok(!final.includes("Still forming"));
  assert.ok(final.includes("Not reported"));
});

test("green renders 'No warning signs found' and nothing ever says legit, safe or verified", () => {
  const green = indicatorCards(ind({ band: "green", ripe: "medium", final: true }), { phase: "final" });
  assert.ok(green.includes("No warning signs found"));

  const every = [];
  for (const band of [...Object.keys(BAND), null]) {
    for (const conf of ["low", "medium", "high", null]) {
      for (const ripe of ["low", "medium", "high", null]) {
        const i = ind({ band, conf, ripe });
        for (const phase of ["checking", "gate", "final"]) {
          every.push(
            indicatorCards(i, { phase, gateInd: i }),
            compactRow(i, { phase }),
            compactRow(i, { phase, compact: true }),
          );
        }
        every.push(gateCard(i, { cost: "Usually 1–5 minutes", could: "Digging deeper could raise confidence to High." }));
      }
    }
  }
  assert.doesNotMatch(every.join("\n"), /legit|safe|verified/i);
  assert.doesNotMatch(JSON.stringify({ RIPE_COPY, DEFS, REC_COPY, SEPARATE_NOTE }), /legit|safe|verified/i);
});

test("test_render_escapes_html: model text is escaped everywhere", () => {
  const evil = "<img src=x onerror=alert(1)>";
  const i = ind();
  i.confidence.basis = evil;
  i.ripeness.basis = evil;
  const html = indicatorCards(i, { phase: "final" });
  assert.ok(html.includes("&lt;img"));
  assert.ok(!html.includes("<img"));
  const gate = gateCard(i, { cost: evil, could: evil, id: evil });
  assert.ok(gate.includes("&lt;img"));
  assert.ok(!gate.includes("<img"));
});

test("a verdict label sent by the server never reaches the page", () => {
  // The UI owns the band words (spec 5.1), so a model-supplied label cannot say 'legitimate'.
  const i = ind({ band: "green" });
  i.verdict.label = "Looks legitimate";
  const html = indicatorCards(i, { phase: "final" }) + compactRow(i, { phase: "final" });
  assert.ok(!/legit/i.test(html));
  assert.ok(html.includes("No warning signs found"));
});

test("junk input degrades to 'Not reported' instead of throwing", () => {
  const junk = [
    null, undefined, {}, "x",
    { confidence: { level: "HIGHEST" }, ripeness: { level: 3 }, verdict: { band: "purple" } },
  ];
  for (const bad of junk) {
    const html = indicatorCards(bad, { phase: "gate" });
    assert.equal(count(html, "Not reported"), 2);
    assert.ok(html.includes("Still forming"));
    assert.doesNotThrow(() => compactRow(bad, {}));
    assert.doesNotThrow(() => gateCard(bad, {}));
  }
});

test("levels are matched case-insensitively", () => {
  const i = ind();
  i.confidence.level = "HIGH";
  assert.ok(indicatorCards(i, { phase: "final" }).includes('aria-label="Confidence High, 3 of 3"'));
});

test("SEPARATE_NOTE is the spec 4.4 line", () => {
  assert.equal(
    SEPARATE_NOTE,
    "These three are scored separately on purpose: a scam can be certain <i>and</i> settled; a good shop can still have loose ends.",
  );
});

// ---------------------------------------------------------------- compact row

test("compactRow: three pills with the verdict, confidence and ripeness", () => {
  const html = compactRow(ind({ band: "red", conf: "medium", ripe: "low" }), { phase: "final" });
  assert.match(html, /^<div class="irow" role="group" aria-label="Indicators">/);
  assert.ok(html.includes("Likely a scam"));
  assert.ok(html.includes('<span class="k">How sure:</span><b>Medium</b>'));
  assert.ok(html.includes('<span class="k">Dig more?</span><b>Low</b>'));
  assert.ok(html.includes('<span class="k">· settled</span>'));
  assert.equal(count(html, '<span class="ipill"'), 3);
  assert.equal(count(html, "SO FAR"), 0);
});

test("compactRow mini meters: 3 cells for confidence, 3 dots for ripeness", () => {
  const html = compactRow(ind({ conf: "medium", ripe: "high" }), { phase: "final" });
  const mm = html.match(/<span class="mm"[^>]*>(.*?)<\/span>/s)[1];
  assert.equal(count(mm, "<i"), 3);
  assert.equal(count(mm, '<i class="f">'), 2);
  const mr = html.match(/<span class="mr"[^>]*>(.*?)<\/span>/s)[1];
  assert.equal(count(mr, "<i"), 3);
  assert.equal(count(mr, '<i class="f">'), 3);
  assert.ok(html.includes("· more to find"));
});

test("compactRow before the answer: group says so far, pills carry SO FAR, no band is a ring", () => {
  const html = compactRow(ind({ band: null }), { phase: "checking" });
  assert.ok(html.includes('aria-label="Indicators so far"'));
  assert.equal(count(html, "SO FAR"), 3);
  assert.ok(html.includes("Still forming"));
  assert.ok(html.includes('data-shape="ring"'));
});

test("compactRow compact mode (phones): icon-only verdict, 'Sure', no short word, no SO FAR tags", () => {
  const html = compactRow(ind({ band: "red", conf: "low", ripe: "medium" }), { phase: "gate", compact: true });
  assert.ok(html.includes('role="img" aria-label="Likely a scam"'));
  assert.equal(count(html, "Likely a scam"), 1, "the label lives only on the icon");
  assert.ok(html.includes('<span class="k">Sure</span><b>Low</b>'));
  assert.ok(html.includes('<span class="k">Dig more?</span><b>Medium</b>'));
  assert.ok(!html.includes("· loose ends"));
  assert.ok(!html.includes("SO FAR"));
  assert.ok(html.includes('aria-label="Indicators so far"'));
});

test("compactRow compact mode with no band: a labelled ring", () => {
  const html = compactRow(ind({ band: null }), { phase: "checking", compact: true });
  assert.ok(html.includes('role="img" aria-label="Still forming"'));
});

test("compactRow shows 'Not reported' with no mini meter for null levels", () => {
  const html = compactRow(ind({ conf: null, ripe: null, final: true }), { phase: "final" });
  assert.equal(count(html, "Not reported"), 2);
  assert.ok(!html.includes('class="mm"') && !html.includes('class="mr"'));
  assert.ok(!html.includes("· settled") && !html.includes("· loose") && !html.includes("· more"));
});

test("compactRow compact mode: a null level is a short dash with a hidden 'Not reported' (R28)", () => {
  const dash = '<b class="nr"><span aria-hidden="true">—</span><span class="sr">Not reported</span></b>';
  const html = compactRow(ind({ band: "orange", conf: null, ripe: null, final: true }), { phase: "final", compact: true });
  assert.equal(count(html, dash), 2, "confidence and ripeness both shrink to the dash");
  assert.ok(!html.includes('<b class="nr">Not reported</b>'));
  assert.equal(count(html, "Not reported"), 2, "the words stay for assistive tech");
  assert.ok(!html.includes('class="mm"') && !html.includes('class="mr"'));

  const one = compactRow(ind({ conf: "high", ripe: null }), { phase: "final", compact: true });
  assert.ok(one.includes('<span class="k">Sure</span><b>High</b>'));
  assert.ok(one.includes(`<span class="k">Dig more?</span>${dash}`));

  const bare = compactRow(ind({ band: null, final: true }), { phase: "final", compact: true });
  assert.ok(bare.includes('<span class="k"><span aria-hidden="true">—</span><span class="sr">Not reported</span></span>'));
});

test("compactRow outside compact mode keeps the full 'Not reported' words (R28)", () => {
  const html = compactRow(ind({ conf: null, ripe: null, final: true }), { phase: "final" });
  assert.equal(count(html, '<b class="nr">Not reported</b>'), 2);
  assert.ok(!html.includes("—") && !html.includes('class="sr"'));
});

test("compactRow with no band in the final answer says 'Not reported'", () => {
  const html = compactRow(ind({ band: null, final: true }), { phase: "final" });
  assert.ok(html.includes("Not reported"));
  assert.ok(!html.includes("Still forming"));
});

// ---------------------------------------------------------------- gate card

test("the recommendation sentences are the spec 5.4 copy, verbatim", () => {
  assert.deepEqual(REC_COPY, {
    high: "We suggest digging deeper: there are open threads likely to change or firm up the answer.",
    medium: "Either choice is reasonable: one loose end is left, but the picture is fairly clear.",
    low: "We suggest wrapping up: the answer is already settled, so more digging is unlikely to change it.",
  });
});

test("gateCard: heading, three replies in order, and the data-decision hooks", () => {
  const html = gateCard(ind({ ripe: "high" }), { cost: "About 3 more minutes", could: "" });
  assert.ok(html.includes("Your call: dig deeper?"));
  const order = [...html.matchAll(/<button type="button" class="reply[^"]*" data-decision="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(order, ["dig", "wrap", "custom"]);
  assert.ok(button(html, "Yes, dig deeper").includes('data-decision="dig"'));
  assert.ok(button(html, "No, wrap up now").includes('data-decision="wrap"'));
  assert.ok(button(html, "Look at something specific…").includes('data-decision="custom"'));
  assert.match(html, /<div class="replies" role="group" aria-label="Choose what happens next">/);
});

test("gateCard with ripeness low: wrap is primary and Recommended", () => {
  const html = gateCard(ind({ ripe: "low" }), {});
  const wrap = button(html, "No, wrap up now");
  assert.match(wrap, /class="reply pri"/);
  assert.ok(wrap.includes("Recommended"));
  assert.ok(wrap.includes('<span class="rec">Recommended</span>'));
  const dig = button(html, "Yes, dig deeper");
  assert.ok(!dig.includes("pri") && !dig.includes("Recommended") && !dig.includes("Optional"));
  assert.ok(html.includes(REC_COPY.low));
});

test("gateCard with ripeness medium: dig is primary and tagged Optional", () => {
  const html = gateCard(ind({ ripe: "medium" }), {});
  const dig = button(html, "Yes, dig deeper");
  assert.match(dig, /class="reply pri"/);
  assert.ok(dig.includes("Optional"));
  assert.ok(!html.includes("Recommended"));
  assert.ok(html.includes(REC_COPY.medium));
});

test("gateCard with ripeness high: dig is primary and Recommended", () => {
  const html = gateCard(ind({ ripe: "high" }), {});
  const dig = button(html, "Yes, dig deeper");
  assert.match(dig, /class="reply pri"/);
  assert.ok(dig.includes("Recommended"));
  assert.ok(html.includes(REC_COPY.high));
  assert.equal(count(html, 'class="reply pri"'), 1);
});

test("gateCard follows the server's wrap recommendation (pushback / snap gate) over ripeness", () => {
  const html = gateCard(ind({ ripe: "medium", recommend: "wrap" }), {});
  const wrap = button(html, "No, wrap up now");
  assert.match(wrap, /class="reply pri"/);
  assert.ok(wrap.includes("Optional"), "medium is still optional either way");
  assert.ok(!button(html, "Yes, dig deeper").includes("pri"));
});

test("gateCard never contradicts itself: high ripeness with a wrap recommendation shows no sentence", () => {
  const html = gateCard(ind({ ripe: "high", recommend: "wrap" }), {});
  assert.match(button(html, "No, wrap up now"), /class="reply pri"/);
  for (const sentence of Object.values(REC_COPY)) assert.ok(!html.includes(sentence));
  assert.ok(!html.includes('class="why-rec"'));
});

test("gateCard with ripeness not reported: no sentence, primary follows ind.recommend", () => {
  const dig = gateCard(ind({ ripe: null, recommend: "dig" }), {});
  const wrap = gateCard(ind({ ripe: null, recommend: "wrap" }), {});
  for (const html of [dig, wrap]) {
    for (const sentence of Object.values(REC_COPY)) assert.ok(!html.includes(sentence));
    assert.ok(!html.includes('class="why-rec"'));
    assert.equal(count(html, 'class="reply pri"'), 1);
  }
  assert.match(button(dig, "Yes, dig deeper"), /class="reply pri"/);
  assert.match(button(wrap, "No, wrap up now"), /class="reply pri"/);
  assert.ok(button(dig, "Yes, dig deeper").includes("Recommended"));
});

test("gateCard: 'Look at something specific…' is never primary", () => {
  for (const ripe of ["low", "medium", "high", null]) {
    assert.ok(!/class="reply pri"[^>]*data-decision="custom"/.test(gateCard(ind({ ripe }), {})));
  }
});

test("gateCard cost line: the plan text, else 'Usually 1–5 minutes'", () => {
  const plan = "About 3 more minutes · searches complaint sites";
  assert.ok(gateCard(ind(), { cost: plan }).includes(plan));
  for (const empty of [undefined, null, "", "   "]) {
    assert.ok(gateCard(ind(), { cost: empty }).includes("Usually 1–5 minutes"));
  }
  assert.ok(gateCard(ind()).includes("Usually 1–5 minutes"));
});

test("gateCard shows ripeness then confidence cards, both marked SO FAR, 'could' on confidence", () => {
  const html = gateCard(ind({ conf: "medium", ripe: "high" }), { could: "Digging deeper could raise confidence to High." });
  assert.equal(count(html, "SO FAR"), 2);
  const ripeAt = html.indexOf('data-kind="ripeness"');
  const confAt = html.indexOf('data-kind="confidence"');
  assert.ok(ripeAt > 0 && confAt > ripeAt, "ripeness card comes first");
  assert.ok(!html.includes('data-kind="verdict"'));
  assert.ok(html.slice(confAt).includes("Two independent records agree. Digging deeper could raise confidence to High."));
  assert.ok(!html.slice(ripeAt, confAt).includes("Digging deeper could"));
  assert.ok(html.includes('class="gate-ind"'));
});

test("gateCard 'could' stands alone when confidence has no basis, and is optional", () => {
  const i = ind();
  i.confidence.basis = null;
  assert.ok(
    gateCard(i, { could: "Digging deeper is unlikely to change anything." })
      .includes('<p class="basis">Digging deeper is unlikely to change anything.</p>'),
  );
  assert.ok(!gateCard(i, {}).includes("Digging deeper"));
});

test("gateCard ids: labelled by its heading, and the id can be made unique", () => {
  assert.ok(gateCard(ind()).includes('aria-labelledby="gate-title"'));
  assert.ok(gateCard(ind()).includes('<h3 id="gate-title">'));
  const second = gateCard(ind(), { id: "gate-2" });
  assert.ok(second.includes('aria-labelledby="gate-2-title"') && second.includes('<h3 id="gate-2-title">'));
});
