import { test } from "node:test";
import assert from "node:assert/strict";
import { FOLLOW_UPS, cleanMarkdown, helpfulKey, plainText } from "../../static/app/actions.js";

test("follow-up chips are the spec's, per mode", () => {
  assert.deepEqual(FOLLOW_UPS.check, ["How do I get my money back?", "How do I report this?", "Write a message to warn my family"]);
  assert.deepEqual(FOLLOW_UPS.chat, ["Dig into one finding", "What should I do next?", "Explain this in simpler words"]);
});

test("helpfulKey", () => {
  assert.equal(helpfulKey("c_ab12"), "ss.helpful.c_ab12");
});

test("cleanMarkdown drops machine comments and trims", () => {
  assert.equal(cleanMarkdown('\n<!--AGENTMETA {"a":1} -->\nHello\n\n\n\nthere\n'), "Hello\n\nthere");
  assert.equal(cleanMarkdown(null), "");
});

test("plainText removes markers but keeps the words", () => {
  const md = "## Red flags\n- **Fake** reviews [1]\n- *New* domain `shop.example`\n> quoted\n\nSee [the BBB](https://www.bbb.org/x) now.";
  assert.equal(plainText(md),
    "Red flags\n- Fake reviews\n- New domain shop.example\nquoted\n\nSee the BBB now.");
});

test("plainText can keep link addresses for copying", () => {
  assert.equal(plainText("[BBB](https://www.bbb.org/x) and [local](/x)", { urls: true }),
    "BBB (https://www.bbb.org/x) and local");
});

test("plainText leaves ordinary text alone", () => {
  assert.equal(plainText("It costs 5 * 3 = 15 and a_b_c stays."), "It costs 5 * 3 = 15 and a_b_c stays.");
});
