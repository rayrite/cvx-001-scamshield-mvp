import { test } from "node:test";
import assert from "node:assert/strict";
import { getPref, setPref, readPrefs, applyPrefs, KEYS } from "../../static/app/prefs.js";

// A storage double that records every write so tests can prove reads never write.
function memory(initial = {}) {
  const data = new Map(Object.entries(initial));
  const writes = [];
  return {
    writes,
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { writes.push(["set", k, v]); data.set(k, String(v)); },
    removeItem: (k) => { writes.push(["remove", k]); data.delete(k); },
  };
}

// A root element double: only the surface applyPrefs may touch.
function fakeRoot() {
  const attrs = {};
  const props = {};
  return {
    attrs,
    props,
    setAttribute: (k, v) => { attrs[k] = String(v); },
    removeAttribute: (k) => { delete attrs[k]; },
    style: { setProperty: (k, v) => { props[k] = v; } },
  };
}

test("test_prefs_fallbacks", () => {
  assert.equal(getPref("view", { getItem: () => "banana" }), "focus");
  assert.equal(getPref("size", { getItem() { throw new Error("blocked"); } }), "18");
  assert.equal(getPref("theme", { getItem: () => "banana" }), "dark");
  assert.equal(getPref("view", { getItem: () => null }), "focus");
  assert.equal(getPref("size", { getItem: () => undefined }), "18");
});

test("getPref returns stored values that are allowed", () => {
  const s = memory({ "ss.view": "report", "ss.size": "20", "ss.theme": "auto" });
  assert.equal(getPref("view", s), "report");
  assert.equal(getPref("size", s), "20");
  assert.equal(getPref("theme", s), "auto");
  assert.equal(getPref("view", memory({ "ss.view": "classic" })), "classic");
  assert.equal(getPref("size", memory({ "ss.size": "16" })), "16");
  assert.equal(getPref("theme", memory({ "ss.theme": "light" })), "light");
});

test("getPref uses the documented localStorage keys", () => {
  const asked = [];
  const s = { getItem: (k) => { asked.push(k); return null; } };
  getPref("view", s); getPref("size", s); getPref("theme", s);
  assert.deepEqual(asked, ["ss.view", "ss.size", "ss.theme"]);
  assert.deepEqual(KEYS, { view: "ss.view", size: "ss.size", theme: "ss.theme" });
});

test("getPref is strict: no trimming, no case folding, no numbers", () => {
  assert.equal(getPref("size", { getItem: () => "17" }), "18");
  assert.equal(getPref("size", { getItem: () => " 20 " }), "18");
  assert.equal(getPref("size", { getItem: () => 20 }), "18");
  assert.equal(getPref("view", { getItem: () => "Focus" }), "focus");
  assert.equal(getPref("view", { getItem: () => "" }), "focus");
  assert.equal(getPref("theme", { getItem: () => "LIGHT" }), "dark");
});

test("getPref with an unknown key is a programming error", () => {
  assert.throws(() => getPref("volume", memory()), /unknown pref/i);
});

test("getPref never writes to storage (controller ruling R7)", () => {
  const s = memory({ "ss.view": "banana" });
  getPref("view", s); getPref("size", s); getPref("theme", s);
  readPrefs(s);
  applyPrefs(fakeRoot(), readPrefs(s));
  assert.deepEqual(s.writes, []);
  assert.equal(s.data.get("ss.view"), "banana"); // a bad value is ignored, not repaired
});

test("a theme with no stored value defaults to the page's UDL mode, else dark", () => {
  assert.equal(getPref("theme", memory()), "dark");
  const had = Object.getOwnPropertyDescriptor(globalThis, "document");
  try {
    globalThis.document = { documentElement: { dataset: { mode: "auto" } } };
    assert.equal(getPref("theme", memory()), "auto");
    globalThis.document = { documentElement: { dataset: { mode: "nonsense" } } };
    assert.equal(getPref("theme", memory()), "dark");
    globalThis.document = { documentElement: { dataset: { mode: "light" } } };
    assert.equal(getPref("theme", memory({ "ss.theme": "dark" })), "dark"); // stored beats UDL
  } finally {
    if (had) Object.defineProperty(globalThis, "document", had); else delete globalThis.document;
  }
});

test("setPref writes valid values and returns true", () => {
  const s = memory();
  assert.equal(setPref("view", "classic", s), true);
  assert.equal(setPref("size", "20", s), true);
  assert.equal(setPref("size", 16, s), true); // a number from a radio handler is fine
  assert.equal(setPref("theme", "light", s), true);
  assert.deepEqual(s.writes, [
    ["set", "ss.view", "classic"],
    ["set", "ss.size", "20"],
    ["set", "ss.size", "16"],
    ["set", "ss.theme", "light"],
  ]);
});

test("setPref refuses invalid values and unknown keys without touching storage", () => {
  const s = memory();
  assert.equal(setPref("view", "banana", s), false);
  assert.equal(setPref("size", "19", s), false);
  assert.equal(setPref("theme", "", s), false);
  assert.equal(setPref("volume", "11", s), false);
  assert.deepEqual(s.writes, []);
});

test("setPref survives a storage that throws (private mode, quota)", () => {
  const s = { setItem() { throw new Error("QuotaExceededError"); } };
  assert.equal(setPref("view", "report", s), false);
});

test("readPrefs: theme is present only when it was explicitly stored", () => {
  assert.deepEqual(readPrefs(memory()), { view: "focus", size: "18" });
  assert.deepEqual(readPrefs(memory({ "ss.theme": "banana" })), { view: "focus", size: "18" });
  assert.deepEqual(
    readPrefs(memory({ "ss.view": "report", "ss.size": "20", "ss.theme": "light" })),
    { view: "report", size: "20", theme: "light" },
  );
  assert.deepEqual(readPrefs({ getItem() { throw new Error("blocked"); } }), { view: "focus", size: "18" });
});

test("applyPrefs sets data-view and --fs, and leaves data-mode alone without a theme", () => {
  const root = fakeRoot();
  applyPrefs(root, { view: "classic", size: "20" });
  assert.deepEqual(root.attrs, { "data-view": "classic" });
  assert.deepEqual(root.props, { "--fs": "20px" });
});

test("applyPrefs sets data-mode only for an allowed explicit theme", () => {
  const root = fakeRoot();
  applyPrefs(root, { view: "focus", size: "18", theme: "light" });
  assert.equal(root.attrs["data-mode"], "light");
  for (const bad of [undefined, null, "", "banana"]) {
    const r = fakeRoot();
    applyPrefs(r, { view: "focus", size: "18", theme: bad });
    assert.equal("data-mode" in r.attrs, false, `theme ${String(bad)} must not set data-mode`);
  }
});

test("applyPrefs validates what it applies", () => {
  const root = fakeRoot();
  applyPrefs(root, { view: "banana", size: "99" });
  assert.equal(root.attrs["data-view"], "focus");
  assert.equal(root.props["--fs"], "18px");
  applyPrefs(fakeRoot(), undefined); // no prefs at all must not throw
});
