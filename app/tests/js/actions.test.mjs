import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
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

// Safari before 16.4 cannot parse a regex lookbehind, and one unparseable literal in any
// module of the import graph leaves /app blank there. Keep them out of the front end.
test("no front-end module uses a regex lookbehind", () => {
  const dir = fileURLToPath(new URL("../../static/app/", import.meta.url));
  const files = readdirSync(dir).filter((f) => f.endsWith(".js"));
  assert.ok(files.length >= 10, "the module list was found");
  for (const file of files) {
    const src = readFileSync(join(dir, file), "utf8");
    assert.doesNotMatch(src, /\(\?<[=!]/, `${file} uses a regex lookbehind`);
  }
});

// Expected values were produced by the lookbehind version these patterns replaced.
test("plainText keeps citations that are glued to a word and drops the standalone ones", () => {
  const cases = [
    ["[1] starts here", "starts here"],
    ["ends here [2]", "ends here"],
    ["word[3] glued", "word[3] glued"],
    ["a [1][2] b", "a [2] b"],
    ["see [1] and [2], [3].", "see  and , ."],
    ["x\n[4] new line", "x\n new line"],
    ["link [1](http://a.b) keep", "link 1 keep"],
    ["[12345] too long", "[12345] too long"],
    ["arr[0] and a[10]", "arr[0] and a[10]"],
    ["[1]*x*", "x"],
  ];
  for (const [input, want] of cases) assert.equal(plainText(input), want, input);
});

test("plainText unwraps emphasis only at word edges", () => {
  const cases = [
    ["*a* *b*", "a b"],
    ["*a*,*b*", "a,b"],
    ["snake_case_word and _em_ here", "snake_case_word and em here"],
    ["(*x*) and [*y*]", "(x) and [y]"],
    ["**bold** *it* __b__ _i_", "bold it b i"],
    ["5 * 3 = 15 and 2*4*6", "5 * 3 = 15 and 2*4*6"],
    ["*start* of text", "start of text"],
    ["end *of text*", "end of text"],
    ["*a**b*", "*a**b*"],
    ["_a_b_", "_a_b_"],
    ["*multi word emphasis here*", "multi word emphasis here"],
    ["x *y* z *w*", "x y z w"],
    ["- *item* one\n- _two_", "- item one\n- two"],
    ["*one*\n*two*", "one\ntwo"],
    ["'*q*'", "'q'"],
    ["word*s* and 1*2*3", "word*s* and 1*2*3"],
  ];
  for (const [input, want] of cases) assert.equal(plainText(input), want, input);
});
