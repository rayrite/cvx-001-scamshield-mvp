// The /app shell: views and the view switcher, the drawer, Settings, the header title,
// the pinned indicator row, the report panel and the bottom sheet. It owns no conversation
// content: the flows hand it the report data and the shell renders it where it is shown.
//
// <html data-view>   the stored view (focus|classic|report), as prefs.js applied it
// <html data-layout> what is rendered: Report falls back to Classic under 1100 px
// <html data-report-fallback> Report chosen at 768-1099 px: header "View full report"
//
// Preferences are written only on an explicit user action (controller ruling R7).
// Sidebar actions are announced as DOM events on `root` so the boot code can route them:
//   "shell:new"                    New check
//   "shell:start-with" {mode}      a "Start with" item

import { applyPrefs, getPref, setPref } from "./prefs.js";
import { icon } from "./glyphs.js";
import { clearPanel, renderPanel } from "./report-panel.js";

const VIEWS = [
  ["focus", "Focus", "focus"],
  ["classic", "Classic", "side"],
  ["report", "Report", "panel"],
];
const OPTIONS = {
  view: VIEWS,
  size: [["16", "16 px"], ["18", "18 px"], ["20", "20 px"]],
  theme: [["dark", "Dark"], ["light", "Light"], ["auto", "Auto"]],
};

const TABLET = "(min-width: 768px)";
const WIDE = "(min-width: 1100px)";

/** Replace `data-icon` placeholders with the inline SVG icons from glyphs.js. */
export function hydrateIcons(scope) {
  for (const el of scope.querySelectorAll("[data-icon]:not([data-icon-done])")) {
    el.insertAdjacentHTML("afterbegin", icon(el.dataset.icon));
    el.dataset.iconDone = "";
  }
}

function isShown(el) {
  return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
}

/**
 * Build one radiogroup of `button[role=radio][data-<key>]`: roving tabindex, arrow
 * keys / Home / End move and select (skipping options hidden at this width), and
 * every selection calls `onPick(value)`.
 */
function buildRadios(group, key, onPick) {
  group.innerHTML = OPTIONS[key].map(([value, label, ico]) =>
    `<button type="button" role="radio" data-${key}="${value}" aria-checked="false" tabindex="-1"` +
    `${key === "view" ? ` title="${label} view"` : ""}>` +
    `${ico ? icon(ico) : ""}<span class="vl">${label}</span></button>`).join("");
  const radios = () => [...group.querySelectorAll("[role=radio]")];

  group.addEventListener("click", (e) => {
    const btn = e.target.closest("[role=radio]");
    if (btn) onPick(btn.dataset[key]);
  });
  group.addEventListener("keydown", (e) => {
    const steps = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    if (!(e.key in steps) && e.key !== "Home" && e.key !== "End") return;
    const shown = radios().filter(isShown);
    if (!shown.length) return;
    e.preventDefault();
    const at = shown.indexOf(document.activeElement);
    let next;
    if (e.key === "Home") next = shown[0];
    else if (e.key === "End") next = shown[shown.length - 1];
    else next = shown[(Math.max(at, 0) + steps[e.key] + shown.length) % shown.length];
    onPick(next.dataset[key]);
    next.focus();
  });
}

function syncRadios(group, key, value) {
  for (const btn of group.querySelectorAll("[role=radio]")) {
    const on = btn.dataset[key] === value;
    btn.setAttribute("aria-checked", String(on));
    btn.tabIndex = on ? 0 : -1;
  }
}

/**
 * Mount the shell on `root` (the element holding #app and the dialogs, normally
 * document.body). `prefs` is readPrefs() output; `demo` shows the Demo mode badge.
 */
export function mountShell(root, { prefs = {}, demo = false } = {}) {
  const html = document.documentElement;
  const $ = (sel) => root.querySelector(sel);
  const app = $("#app");
  const sidebar = $("#sidebar");
  const scrim = $(".scrim");
  const menuBtn = $(".menu-btn");
  const main = $(".main");
  const report = $("#report");
  const settings = $("#settings");
  const sheet = $("#sheet");
  const reportBody = $("#report-body");
  const sheetBody = $("#sheet-body");
  const title = $("#title");
  const pin = $("#pin");
  const tablet = matchMedia(TABLET);
  const wide = matchMedia(WIDE);
  const state = { view: prefs.view ?? getPref("view"), size: prefs.size ?? getPref("size"), theme: prefs.theme };

  hydrateIcons(root);
  $("#demo-badge").hidden = !demo;

  const groups = [...root.querySelectorAll("[data-switch]")];
  for (const g of groups) {
    const key = g.dataset.switch;
    buildRadios(g, key, (value) => pick(key, value));
  }

  // what is rendered for the stored view at the current width
  function layout() {
    return state.view === "report" && !wide.matches ? "classic" : state.view;
  }
  // the radio that reads as checked: Report is not offered on phones, so it reads Classic
  function shownView() {
    return state.view === "report" && !tablet.matches ? "classic" : state.view;
  }
  function drawerMode() {
    return !tablet.matches || layout() === "focus";
  }

  function render() {
    applyPrefs(html, state);
    html.dataset.layout = layout();
    html.toggleAttribute("data-report-fallback", state.view === "report" && tablet.matches && !wide.matches);
    for (const g of groups) {
      const key = g.dataset.switch;
      syncRadios(g, key, key === "view" ? shownView() : key === "theme" ? (state.theme ?? getPref("theme")) : state[key]);
    }
    if (!drawerMode()) closeDrawer({ restore: false });
  }

  function pick(key, value) {
    setPref(key, value);           // explicit user action: persist
    state[key] = value;
    render();
  }

  // ------------------------------------------------------------------ drawer
  function openDrawer() {
    if (!drawerMode()) {
      sidebar.querySelector(".new-btn")?.focus();
      return;
    }
    app.dataset.drawer = "open";
    scrim.hidden = false;
    menuBtn.setAttribute("aria-expanded", "true");
    main.inert = true;
    report.inert = true;
    sidebar.querySelector(".sb-close").focus();
  }
  function closeDrawer({ restore = true } = {}) {
    if (app.dataset.drawer !== "open") return;
    delete app.dataset.drawer;
    scrim.hidden = true;
    menuBtn.setAttribute("aria-expanded", "false");
    main.inert = false;
    report.inert = false;
    if (restore) menuBtn.focus();
  }

  // ------------------------------------------------------------------ dialogs
  function openDialog(dlg, opener) {
    const back = opener ?? document.activeElement;
    dlg.addEventListener("close", () => {
      const target = back && back.isConnected && isShown(back) ? back : (drawerMode() ? menuBtn : null);
      target?.focus();
    }, { once: true });
    dlg.showModal();
  }
  function openSettings() {
    const fromDrawer = app.dataset.drawer === "open";
    closeDrawer({ restore: false });
    openDialog(settings, fromDrawer ? menuBtn : document.activeElement);
  }

  // ------------------------------------------------------------------ the report
  // The panel and the sheet render the same data, each with its own id prefix: the sheet
  // is built from the data, never copied from the panel, so no id is duplicated.
  let reportData = null;

  function setReport(data) {
    reportData = data ?? null;
    if (reportData) renderPanel(reportBody, reportData);
    else clearPanel(reportBody);
    if (!sheet.open) return;
    // the sheet is open while the check moves on (tablet in Report view): keep it live
    if (reportData) renderPanel(sheetBody, { ...reportData, idPrefix: "sheet" });
    else sheet.close();
  }
  function openSheet(opener) {
    if (reportData) renderPanel(sheetBody, { ...reportData, idPrefix: "sheet", tab: "summary" });
    else clearPanel(sheetBody);
    openDialog(sheet, opener);
  }
  for (const dlg of [settings, sheet]) {
    // a click on the backdrop lands on the dialog element itself
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  }

  // ------------------------------------------------------------------ actions
  root.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act], [data-mode]");
    if (!el || !root.contains(el)) return;
    if (el.matches(".sb-item[data-mode]")) {
      closeDrawer({ restore: false });
      root.dispatchEvent(new CustomEvent("shell:start-with", { detail: { mode: el.dataset.mode } }));
      return;
    }
    switch (el.dataset.act) {
      case "open-drawer": openDrawer(); break;
      case "close-drawer": closeDrawer(); break;
      case "settings": openSettings(); break;
      case "close-dialog": el.closest("dialog").close(); break;
      case "report-sheet": openSheet(el); break;
      case "new":
        closeDrawer({ restore: false });
        root.dispatchEvent(new CustomEvent("shell:new"));
        break;
      default: break;
    }
  });
  // a history item or link chosen from the drawer closes it
  sidebar.addEventListener("click", (e) => {
    if (e.target.closest("#history button, a[href]")) closeDrawer({ restore: false });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && app.dataset.drawer === "open") {
      e.preventDefault();
      closeDrawer();
    }
  });

  tablet.addEventListener("change", render);
  wide.addEventListener("change", render);
  render();

  return {
    /** Render a view without persisting it (a click on the switcher persists). */
    setView(view) {
      if (!OPTIONS.view.some(([v]) => v === view)) return;
      state.view = view;
      render();
    },
    openDrawer,
    closeDrawer,
    /** The header title; empty or null shows the brand instead. */
    setTitle(text) {
      const t = text ? String(text) : "";
      title.textContent = t;
      title.hidden = !t;
      html.toggleAttribute("data-titled", Boolean(t));
    },
    /** The pinned indicator row under the header (trusted HTML from the render modules); null hides it. */
    setPinned(markup) {
      pin.innerHTML = markup ?? "";
      pin.hidden = !markup;
    },
    /**
     * Show the report in the panel (`aside#report`) and keep the sheet's copy current; null
     * clears both back to "Your report builds here".
     * data: {phase, ind, gateInd, sections, sources, full?} (see report-panel.js).
     */
    setReport,
    /** Open the report in the bottom sheet (`dialog#sheet`, modal, Esc closes, focus returns to `opener`). */
    openSheet,
  };
}
