import { test } from "node:test";
import assert from "node:assert/strict";
import { GROUPS, groupItems, groupOf, secondLine, wantsRecheck } from "../../static/app/history.js";

// Local noon on a fixed day, so "calendar day" arithmetic does not depend on the time zone.
const NOW = new Date(2026, 11, 17, 12, 0, 0);
const daysAgo = (n, hour = 9) => new Date(2026, 11, 17 - n, hour, 0, 0).toISOString();

const ind = (conf, ripe) => ({
  verdict: { band: "red", label: "Likely a scam", rubric: "" },
  confidence: { level: conf, basis: null },
  ripeness: { level: ripe, basis: null, score: null },
  final: true,
  recommend: "wrap",
});

test("groupOf buckets by calendar day", () => {
  assert.equal(groupOf(daysAgo(0, 1), NOW), "Today");
  assert.equal(groupOf(daysAgo(1, 23), NOW), "Yesterday");
  assert.equal(groupOf(daysAgo(2), NOW), "Previous 7 days");
  assert.equal(groupOf(daysAgo(7), NOW), "Previous 7 days");
  assert.equal(groupOf(daysAgo(8), NOW), "Older");
  assert.equal(groupOf(daysAgo(90), NOW), "Older");
});

test("groupOf puts a missing or unreadable date in Older and a future one in Today", () => {
  assert.equal(groupOf(null, NOW), "Older");
  assert.equal(groupOf("not a date", NOW), "Older");
  assert.equal(groupOf(new Date(2026, 11, 18, 3, 0, 0).toISOString(), NOW), "Today");
});

test("groupItems keeps the order inside a group and drops empty groups", () => {
  const items = [
    { id: "a", created: daysAgo(0) },
    { id: "b", created: daysAgo(0, 8) },
    { id: "c", created: daysAgo(20) },
  ];
  assert.deepEqual(groupItems(items, NOW).map(([g, rows]) => [g, rows.map((r) => r.id)]),
    [["Today", ["a", "b"]], ["Older", ["c"]]]);
  assert.deepEqual(groupItems([], NOW), []);
  assert.deepEqual(GROUPS, ["Today", "Yesterday", "Previous 7 days", "Older"]);
});

test("secondLine of a finished item is Sure / Dig more, with Not reported for null", () => {
  assert.equal(secondLine({ status: "done", indicators: ind("high", "low") }), "Sure: High · Dig more: Low");
  assert.equal(secondLine({ status: "done", indicators: ind("medium", null) }), "Sure: Medium · Dig more: Not reported");
  assert.equal(secondLine({ status: "done", indicators: null }), "Sure: Not reported · Dig more: Not reported");
});

test("secondLine of a running check and a check at its gate", () => {
  assert.equal(secondLine({ status: "running", indicators: ind("low", "low") }), "Checking… sure so far: Low");
  assert.equal(secondLine({ status: "queued", indicators: null }), "Checking… sure so far: Not reported");
  assert.equal(secondLine({ status: "awaiting_gate", indicators: ind("high", "low") }), "Waiting for your call");
});

test("secondLine of a check that did not finish", () => {
  assert.equal(secondLine({ status: "error", indicators: null }), "Didn't finish");
  assert.equal(secondLine({ status: "stopped", indicators: ind("low", "low") }), "Stopped");
});

test("wantsRecheck: only a finished item with High ripeness", () => {
  assert.equal(wantsRecheck({ status: "done", indicators: ind("high", "high") }), true);
  assert.equal(wantsRecheck({ status: "done", indicators: ind("high", "low") }), false);
  assert.equal(wantsRecheck({ status: "done", indicators: ind("high", "medium") }), false);
  assert.equal(wantsRecheck({ status: "done", indicators: null }), false);
  assert.equal(wantsRecheck({ status: "running", indicators: ind("low", "high") }), false);
  assert.equal(wantsRecheck({ status: "awaiting_gate", indicators: ind("low", "high") }), false);
});
