// Service worker: the single writer of state. Syncs sources, runs actions, notifies.
import { initialState, reduce } from "./core/state.js";
import { plannerUrl, parseCanvasJson, plannerToItems, nextLink } from "./core/canvas.js";
import { PL_ORIGIN } from "./core/prairielearn.js";
import { emailSignal } from "./core/signals.js";
import { aiBreakdown } from "./core/ai.js";
import { TEMPLATES } from "./core/model.js";
import { rank, clearForToday } from "./core/sizing.js";

const KEY = "state";
let queue = Promise.resolve();

async function load() {
  const got = await chrome.storage.local.get(KEY);
  const s = got[KEY] || initialState();
  const base = initialState();
  s.settings = { ...base.settings, ...(s.settings || {}) };
  s.meta = { ...base.meta, ...(s.meta || {}) };
  return s;
}

// Serialize every state change so concurrent syncs never clobber each other.
function dispatch(action) {
  const run = queue.then(async () => {
    const state = await load();
    const { state: next, events } = reduce(state, action);
    await chrome.storage.local.set({ [KEY]: next });
    await afterChange(next, events);
    return { ok: true, events: events.map((e) => ({ type: e.type, id: e.bubble && e.bubble.id })) };
  });
  queue = run.catch(() => {});
  return run;
}

async function afterChange(state, events) {
  for (const e of events) {
    if (e.auto && (e.type === "popped" || e.type === "subtaskPopped")) {
      const what = e.type === "popped" ? e.bubble.title : `${e.subtask.title} (${e.bubble.title})`;
      notify(`pop-${e.bubble.id}-${Date.now()}`, "Popped", `${what}. Nice.`);
    }
  }
  await updateBadge(state);
}

async function updateBadge(state) {
  const end = new Date();
  end.setHours(23, 59, 59, 999);
  const n = state.bubbles.filter((b) => !b.done && !b.suggested && b.due && new Date(b.due) <= end).length;
  await chrome.action.setBadgeText({ text: n ? String(n) : "" });
  await chrome.action.setBadgeBackgroundColor({ color: "#5b6cff" });
}

function notify(id, title, message) {
  try {
    chrome.notifications.create(id, { type: "basic", iconUrl: chrome.runtime.getURL("icons/icon128.png"), title, message });
  } catch (_) { /* notifications are optional */ }
}

// ---------- Canvas ----------
async function syncCanvas() {
  const state = await load();
  const host = state.settings.canvasHost;
  let url = plannerUrl(host);
  const items = [];
  try {
    for (let page = 0; url && page < 10; page++) {
      const res = await fetch(url, { credentials: "include", headers: { Accept: "application/json" } });
      if (res.status === 401 || res.status === 403) throw new Error("Log in to Canvas in this browser");
      if (!res.ok) throw new Error(`Canvas returned ${res.status}`);
      const text = await res.text();
      let data;
      try { data = parseCanvasJson(text); } catch { throw new Error("Log in to Canvas in this browser"); }
      items.push(...plannerToItems(data, host));
      url = nextLink(res.headers.get("link"));
    }
    await dispatch({ op: "synced", source: "canvas", items });
    return { ok: true, count: items.length };
  } catch (err) {
    await dispatch({ op: "syncError", source: "canvas", error: err.message });
    return { ok: false, error: err.message };
  }
}

// ---------- PrairieLearn (parsed in an offscreen document, since workers have no DOM) ----------
async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  await chrome.offscreen.createDocument({
    url: "src/offscreen.html",
    reasons: ["DOM_PARSER"],
    justification: "Parse PrairieLearn assessment pages the student is logged into",
  });
}

async function parseInOffscreen(kind, html, url) {
  await ensureOffscreen();
  return chrome.runtime.sendMessage({ target: "offscreen", kind, html, url });
}

async function syncPrairieLearn() {
  const state = await load();
  if (!state.settings.plEnabled) return { ok: true, skipped: true };
  try {
    const origin = state.settings.plOrigin || PL_ORIGIN;
    const home = await fetch(`${origin}/pl`, { credentials: "include" });
    if (!home.ok) throw new Error(`PrairieLearn returned ${home.status}`);
    if (/\/login|\/pl\/auth/.test(home.url)) throw new Error("Log in to PrairieLearn in this browser");
    const pages = await parseInOffscreen("plHome", await home.text(), home.url);
    const items = [];
    for (const pageUrl of (pages || []).slice(0, 12)) {
      const res = await fetch(pageUrl, { credentials: "include" });
      if (!res.ok) continue;
      items.push(...((await parseInOffscreen("plAssessments", await res.text(), pageUrl)) || []));
    }
    await dispatch({ op: "synced", source: "prairielearn", items });
    return { ok: true, count: items.length };
  } catch (err) {
    await dispatch({ op: "syncError", source: "prairielearn", error: err.message });
    return { ok: false, error: err.message };
  }
}

async function syncAll() {
  const [canvas, prairielearn] = await Promise.all([syncCanvas(), syncPrairieLearn()]);
  return { canvas, prairielearn };
}

// ---------- AI breakdown ----------
async function breakdown(id) {
  const state = await load();
  const b = state.bubbles.find((x) => x.id === id);
  if (!b) return { ok: false, error: "Bubble not found" };
  let subtasks;
  let via = "template";
  if (state.settings.aiKey) {
    try {
      subtasks = await aiBreakdown(b, { apiKey: state.settings.aiKey, model: state.settings.aiModel });
      via = "ai";
    } catch (err) {
      subtasks = null;
      via = `template (AI failed: ${err.message})`;
    }
  }
  if (!subtasks) subtasks = (TEMPLATES[b.type] || TEMPLATES.assignment).map(([title, difficulty]) => ({ title, difficulty }));
  await dispatch({ op: "setSubtasks", id, subtasks });
  return { ok: true, via };
}

// ---------- "Detect applications anywhere" (optional permission) ----------
const ANYWHERE_ID = "clarity-confirm-anywhere";
async function setAnywhere(enabled) {
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [ANYWHERE_ID] });
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [ANYWHERE_ID] });
  if (enabled) {
    await chrome.scripting.registerContentScripts([{
      id: ANYWHERE_ID,
      matches: ["https://*/*"],
      js: ["src/content/confirm.js"],
      runAt: "document_idle",
    }]);
  }
  await dispatch({ op: "settings", settings: { anywhere: !!enabled } });
  return { ok: true };
}

// ---------- Morning brief ----------
async function morning() {
  const state = await load();
  const top = rank(state.bubbles)[0];
  if (!top) return;
  const clear = clearForToday(state.bubbles);
  notify("morning", "Your one thing", clear ? `${top.bubble.title}. Nothing else is due today.` : top.bubble.title);
}

function scheduleMorning(hour = 8) {
  const t = new Date();
  t.setHours(hour, 0, 0, 0);
  if (t.getTime() <= Date.now()) t.setDate(t.getDate() + 1);
  chrome.alarms.create("morning", { when: t.getTime(), periodInMinutes: 24 * 60 });
}

// ---------- wiring ----------
chrome.runtime.onInstalled.addListener(async (details) => {
  const state = await load();
  await chrome.storage.local.set({ [KEY]: state });
  chrome.alarms.create("sync", { periodInMinutes: 30, delayInMinutes: 1 });
  scheduleMorning(state.settings.morningHour);
  try { await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }); } catch (_) {}
  if (details.reason === "install") chrome.tabs.create({ url: chrome.runtime.getURL("src/ui/home.html?welcome=1") });
});

chrome.runtime.onStartup.addListener(() => { syncAll(); });

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "sync") syncAll();
  if (alarm.name === "morning") morning();
});

chrome.notifications?.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL("src/ui/home.html") });
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.target === "offscreen") return false;
  const handle = async () => {
    switch (msg.kind) {
      case "action": return dispatch(msg.action);
      case "sync": return syncAll();
      case "breakdown": return breakdown(msg.id);
      case "anywhere": return setAnywhere(msg.enabled);
      case "plPage": return dispatch({ op: "synced", source: "prairielearn-page", items: msg.items });
      case "canvasData": return dispatch({ op: "synced", source: "canvas", items: msg.items });
      case "emails": {
        let n = 0;
        for (const email of msg.emails || []) {
          const sig = emailSignal(email);
          if (!sig) continue;
          if (sig.kind === "confirm") await dispatch({ op: "confirm", text: sig.text, from: "email" });
          else await dispatch({ op: "suggest", item: sig.item });
          n++;
        }
        return { ok: true, signals: n };
      }
      case "confirmPage": return dispatch({ op: "confirm", text: msg.text, host: msg.host, from: "page" });
      case "morningTest": await morning(); return { ok: true };
      default: return { ok: false, error: `unknown ${msg.kind}` };
    }
  };
  handle().then(reply, (err) => reply({ ok: false, error: err.message }));
  return true;
});
