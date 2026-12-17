import { test } from "node:test";
import assert from "node:assert/strict";
import { esc, icon, verdictGlyph, BANDS, STILL_FORMING, ICON_NAMES } from "../../static/app/glyphs.js";

test("esc escapes the five HTML-significant characters", () => {
  assert.equal(esc(`<img src=x onerror="alert('1')">&`), "&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;");
});

test("esc is safe on non-strings", () => {
  assert.equal(esc(null), "");
  assert.equal(esc(undefined), "");
  assert.equal(esc(42), "42");
});

test("icon renders a decorative svg unless it has a label", () => {
  const plain = icon("clock");
  assert.match(plain, /^<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">/);
  const labelled = icon("clock", "In progress");
  assert.match(labelled, /role="img" aria-label="In progress"/);
  assert.doesNotMatch(labelled, /aria-hidden/);
  assert.match(icon("clock", "", "dot-s"), /^<svg class="dot-s"/);
});

test("icon escapes its label and class", () => {
  const html = icon("clock", `"><script>`, `x" onload="y`);
  assert.doesNotMatch(html, /<script/);
  assert.doesNotMatch(html, /onload="y/);
});

test("every named icon renders an svg, and an unknown name renders nothing", () => {
  assert.ok(ICON_NAMES.length >= 20);
  for (const name of ICON_NAMES) assert.match(icon(name), /^<svg .*<\/svg>$/s, name);
  assert.equal(icon("no-such-icon"), "");
});

test("the icon set has no 'legit' glyph (the UI never says legitimate)", () => {
  for (const name of ICON_NAMES) assert.doesNotMatch(name, /legit|safe|verified/i);
  assert.doesNotMatch(ICON_NAMES.map((n) => icon(n)).join(""), /legit|safe|verified/i);
});

test("four bands, four distinct shapes, with plain labels", () => {
  const shapes = { red: "octagon", orange: "triangle", yellow: "diamond", green: "circle" };
  const labels = {
    red: "Likely a scam", orange: "Several red flags", yellow: "Be careful", green: "No warning signs found",
  };
  for (const [band, shape] of Object.entries(shapes)) {
    const svg = verdictGlyph(band);
    assert.match(svg, new RegExp(`data-band="${band}"`));
    assert.match(svg, new RegExp(`data-shape="${shape}"`));
    assert.match(svg, new RegExp(`role="img" aria-label="${labels[band]}"`));
    assert.match(svg, /^<svg class="gl" /);
    assert.equal(BANDS[band].label, labels[band]);
  }
  assert.equal(new Set(Object.keys(shapes).map((b) => verdictGlyph(b))).size, 4);
});

test("band rubric labels match the verdict rubric", () => {
  assert.deepEqual(
    Object.fromEntries(Object.entries(BANDS).map(([k, v]) => [k, v.rubric])),
    { red: "Scam pattern match", orange: "Multiple red flags", yellow: "Caution", green: "No adverse findings" },
  );
});

test("red and orange carry '!', yellow carries '?', green carries a check", () => {
  // The mark is drawn with strokes (no text), so assert on the distinct path data.
  const mark = (band) => verdictGlyph(band).match(/<svg.*<\/svg>/s)[0];
  assert.match(mark("red"), /M12 7v6\.2/);
  assert.match(mark("orange"), /M12 9v5/);
  assert.match(mark("yellow"), /M9\.4 9\.4/);
  assert.match(mark("green"), /M7\.3 12\.3l3\.1 3\.1 6\.3-6\.6/);
});

test("a missing or unknown band is a dashed ring labelled 'Still forming'", () => {
  for (const band of [null, undefined, "", "purple"]) {
    const svg = verdictGlyph(band);
    assert.match(svg, /data-shape="ring"/);
    assert.match(svg, /data-band="none"/);
    assert.match(svg, new RegExp(`aria-label="${STILL_FORMING}"`));
    assert.match(svg, /stroke-dasharray/);
  }
});

test("verdictGlyph options: custom class, decorative, label override", () => {
  assert.match(verdictGlyph("red", "dot-s"), /^<svg class="dot-s" /);
  const deco = verdictGlyph("red", "gl", { decorative: true });
  assert.match(deco, /aria-hidden="true"/);
  assert.doesNotMatch(deco, /aria-label|role=/);
  assert.match(verdictGlyph(null, "gl", { label: "Not reported" }), /aria-label="Not reported"/);
});
