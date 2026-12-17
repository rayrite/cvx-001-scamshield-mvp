// Reading preferences kept in localStorage: view, reading size, theme.
//
// Reads never write (controller ruling R7): a missing, corrupt or unreadable value falls
// back to its default and the stored value is left alone. Only an explicit user action
// calls setPref. All three work on a throwing storage (private mode, blocked cookies).

export const KEYS = { view: "ss.view", size: "ss.size", theme: "ss.theme" };

const ALLOWED = {
  view: ["focus", "classic", "report"],
  size: ["16", "18", "20"],
  theme: ["dark", "light", "auto"],
};
const DEFAULTS = { view: "focus", size: "18", theme: "dark" };

function definition(key) {
  if (!Object.hasOwn(KEYS, key)) throw new Error(`unknown pref "${key}"`);
  return { storageKey: KEYS[key], allowed: ALLOWED[key] };
}

// `globalThis.localStorage` itself throws in some browsers when storage is blocked.
function defaultStorage() {
  try { return globalThis.localStorage; } catch { return null; }
}

/** The stored value if it is one of the allowed values, else null. Never writes. */
function stored(key, storage) {
  const { storageKey, allowed } = definition(key);
  try {
    const store = storage === undefined ? defaultStorage() : storage;
    const value = store?.getItem(storageKey);
    return allowed.includes(value) ? value : null;
  } catch {
    return null;
  }
}

// With no stored theme the page follows the mode /udl.js set from udl.json, which is
// readable from <html data-mode>. Outside a browser, or if it is unusable, dark.
function udlMode() {
  const mode = globalThis.document?.documentElement?.dataset?.mode;
  return ALLOWED.theme.includes(mode) ? mode : DEFAULTS.theme;
}

/** A preference as a validated string, falling back to its default. Never writes. */
export function getPref(key, storage) {
  return stored(key, storage) ?? (key === "theme" ? udlMode() : DEFAULTS[key]);
}

/**
 * Persist a preference. Returns true when written, false for an unknown key, a value
 * that is not allowed, or a storage that refuses the write.
 */
export function setPref(key, value, storage) {
  if (!Object.hasOwn(KEYS, key)) return false;
  const { storageKey, allowed } = definition(key);
  const text = String(value);
  if (!allowed.includes(text)) return false;
  try {
    const store = storage === undefined ? defaultStorage() : storage;
    if (!store) return false;
    store.setItem(storageKey, text);
    return true;
  } catch {
    return false;
  }
}

/**
 * The preferences to apply at boot: `{view, size}` always, and `theme` only when it was
 * explicitly stored, so an untouched visitor keeps the mode /udl.js chose.
 */
export function readPrefs(storage) {
  const prefs = { view: getPref("view", storage), size: getPref("size", storage) };
  const theme = stored("theme", storage);
  if (theme) prefs.theme = theme;
  return prefs;
}

/**
 * Reflect preferences on the root element: `data-view`, the `--fs` reading size, and
 * `data-mode` (the attribute /udl.js already uses) only for an allowed explicit theme.
 */
export function applyPrefs(root, prefs) {
  const p = prefs ?? {};
  const view = ALLOWED.view.includes(p.view) ? p.view : DEFAULTS.view;
  const size = ALLOWED.size.includes(String(p.size)) ? String(p.size) : DEFAULTS.size;
  root.setAttribute("data-view", view);
  root.style.setProperty("--fs", `${size}px`);
  if (ALLOWED.theme.includes(p.theme)) root.setAttribute("data-mode", p.theme);
}
