import { rank, radii, reasons, humanDue, clearForToday } from "../core/sizing.js";
import { stats, weekSummary } from "../core/model.js";
import { pack } from "../core/layout.js";
import { normalizeHost } from "../core/canvas.js";

const $ = (id) => document.getElementById(id);
const mode = document.body.dataset.mode;
const HUES = { assignment: 230, application: 160, hackathon: 280, event: 30, class: 200, project: 330, other: 260 };

let state = null;
let openId = null;
const nodes = new Map();

// ---------- messaging ----------
async function act(action) {
  const res = await chrome.runtime.sendMessage({ kind: "action", action });
  if (res && !res.ok) toast(res.error || "Something went wrong");
  return res;
}

async function loadState() {
  const got = await chrome.storage.local.get("state");
  return got.state || null;
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.state) return;
  const prev = state;
  state = changes.state.newValue;
  if (!state) return;
  animateAutoPops(prev, state);
  render();
});

// ---------- rendering ----------
function render() {
  if (!state) return;
  const now = Date.now();
  const ranked = rank(state.bubbles, now);
  const st = stats(state.bubbles, now);
  $("stats").innerHTML = `<b>${st.popsToday}</b> popped today &middot; <b>${st.streak}</b> day streak &middot; <b>${ranked.length}</b> left`;

  const clear = clearForToday(state.bubbles, now);
  const banner = $("banner");
  if (ranked.length && clear && st.popsToday > 0) {
    banner.hidden = false;
    banner.textContent = "You're clear for today. Anything else is a bonus.";
  } else banner.hidden = true;

  renderSuggestions();
  renderField(ranked);
  renderSyncStatus();
  if (openId) renderDrawer();
}

function renderField(ranked) {
  const field = $("field");
  $("empty").hidden = ranked.length > 0;
  const w = field.clientWidth || 800;
  const h = field.clientHeight || 500;
  const maxR = Math.min(mode === "panel" ? 110 : 150, Math.min(w, h) / 3.2);
  const rs = radii(ranked, Math.max(26, maxR * 0.28), maxR);
  const spots = pack(rs, w, h, 10);
  const keep = new Set();
  ranked.forEach(({ bubble }, i) => {
    keep.add(bubble.id);
    let el = nodes.get(bubble.id);
    const isNew = !el;
    if (!el) {
      el = document.createElement("div");
      el.className = "bubble";
      el.tabIndex = 0;
      el.setAttribute("role", "button");
      el.style.setProperty("--delay", `${(i % 7) * -0.8}s`);
      el.addEventListener("click", () => openDrawer(bubble.id));
      el.addEventListener("keydown", (e) => { if (e.key === "Enter") openDrawer(bubble.id); });
      field.appendChild(el);
      nodes.set(bubble.id, el);
    }
    const p = spots[i];
    const d = p.r * 2;
    el.dataset.id = bubble.id;
    el.style.setProperty("--h", HUES[bubble.type] ?? 260);
    el.style.left = `${p.x - p.r}px`;
    el.style.top = `${p.y - p.r}px`;
    el.style.width = `${d}px`;
    el.style.height = `${d}px`;
    if (isNew) { // appear in place instead of flying in from the corner
      el.style.transition = "none";
      void el.offsetWidth;
      el.style.transition = "";
    }
    el.style.fontSize = `${Math.max(10, Math.min(20, p.r / 4.2))}px`;
    el.classList.toggle("one", i === 0);
    const sub = bubble.due ? humanDue(bubble.due) : bubble.course || bubble.type;
    el.innerHTML = `${i === 0 ? '<span class="tag">your one thing</span>' : ""}<span class="t"></span>${p.r > 40 ? '<span class="s"></span>' : ""}`;
    el.querySelector(".t").textContent = bubble.title;
    const s = el.querySelector(".s");
    if (s) s.textContent = sub;
    el.setAttribute("aria-label", `${bubble.title}, ${sub}`);
  });
  for (const [id, el] of nodes) {
    if (!keep.has(id) && !el.classList.contains("popping")) { el.remove(); nodes.delete(id); }
  }
}

function renderSuggestions() {
  const box = $("suggestions");
  const sug = state.bubbles.filter((b) => b.suggested && !b.done);
  box.hidden = sug.length === 0;
  box.innerHTML = sug.length ? `<span class="label">From your inbox:</span>` : "";
  for (const b of sug.slice(0, 6)) {
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.innerHTML = `<span></span><button class="primary" data-a="accept">Add</button><button data-a="dismiss">&times;</button>`;
    chip.firstChild.textContent = b.title.slice(0, 60);
    chip.querySelector("[data-a=accept]").onclick = () => act({ op: "accept", id: b.id });
    chip.querySelector("[data-a=dismiss]").onclick = () => act({ op: "dismiss", id: b.id });
    box.appendChild(chip);
  }
}

function renderSyncStatus() {
  const src = state.meta.sources || {};
  const parts = [];
  for (const [name, s] of Object.entries(src)) {
    if (name === "prairielearn-page") continue;
    const label = name === "canvas" ? "Canvas" : name === "prairielearn" ? "PrairieLearn" : name;
    parts.push(s.ok ? `${label} synced ${ago(s.at)}` : `${label}: ${s.error}`);
  }
  $("syncStatus").textContent = parts.join(" · ");
}

function ago(ts) {
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  return `${Math.round(m / 60)}h ago`;
}

// ---------- pop effects ----------
function burst(el) {
  const field = $("field");
  const r = el.getBoundingClientRect();
  const fr = field.getBoundingClientRect();
  const cx = r.left - fr.left + r.width / 2;
  const cy = r.top - fr.top + r.height / 2;
  const hue = getComputedStyle(el).getPropertyValue("--h") || 230;
  for (let i = 0; i < 18; i++) {
    const s = document.createElement("span");
    s.className = "spark";
    const a = (i / 18) * Math.PI * 2;
    const dist = r.width / 2 + 30 + Math.random() * 40;
    s.style.left = `${cx}px`;
    s.style.top = `${cy}px`;
    s.style.background = `hsl(${hue}, 90%, ${60 + Math.random() * 25}%)`;
    s.style.setProperty("--dx", `${Math.cos(a) * dist}px`);
    s.style.setProperty("--dy", `${Math.sin(a) * dist}px`);
    field.appendChild(s);
    setTimeout(() => s.remove(), 750);
  }
}

function popAnimation(id) {
  const el = nodes.get(id);
  if (!el) return Promise.resolve();
  burst(el);
  el.classList.add("popping");
  return new Promise((res) => setTimeout(() => { el.remove(); nodes.delete(id); res(); }, 450));
}

function animateAutoPops(prev, next) {
  if (!prev) return;
  const wasOpen = new Set(prev.bubbles.filter((b) => !b.done).map((b) => b.id));
  for (const b of next.bubbles) if (b.done && wasOpen.has(b.id) && !b.dismissed) popAnimation(b.id);
}

// ---------- drawer ----------
function openDrawer(id) {
  openId = id;
  $("drawer").hidden = false;
  renderDrawer();
}

function closeDrawer() {
  openId = null;
  $("drawer").hidden = true;
}

function toLocalInput(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 16);
}

function renderDrawer() {
  const b = state.bubbles.find((x) => x.id === openId);
  if (!b || b.done) { closeDrawer(); return; }
  if (document.activeElement !== $("dTitle")) $("dTitle").value = b.title;
  const meta = [b.type, b.course, b.source !== "manual" ? `from ${b.source}` : null].filter(Boolean).join(" · ");
  $("dMeta").textContent = meta;
  const why = reasons(b);
  $("dWhy").textContent = why.length ? `Big because: ${why.join(", ")}.` : "Small and calm. No deadline pressure.";
  if (document.activeElement !== $("dDue")) $("dDue").value = toLocalInput(b.due);
  const ul = $("dSubs");
  ul.innerHTML = "";
  for (const s of b.subtasks) {
    const li = document.createElement("li");
    li.className = s.done ? "done" : "";
    li.innerHTML = `<button class="check" aria-label="Complete step"></button><span></span><em class="diff">${s.difficulty}</em>`;
    li.querySelector("span").textContent = s.title;
    const btn = li.querySelector("button");
    btn.disabled = s.done;
    btn.onclick = async () => {
      const el = nodes.get(b.id);
      if (el) burst(el);
      const remaining = b.subtasks.filter((x) => !x.done).length;
      if (remaining === 1) await popAnimation(b.id);
      act({ op: "subtask", id: b.id, subId: s.id });
    };
    ul.appendChild(li);
  }
  if (!b.subtasks.length) ul.innerHTML = `<li class="hint">No steps yet. Add one, or break it down.</li>`;
  const open = $("dOpen");
  open.hidden = !b.url;
  if (b.url) open.href = b.url;
}

function wireDrawer() {
  document.querySelector("[data-close=drawer]").onclick = closeDrawer;
  $("dTitle").addEventListener("change", (e) => act({ op: "update", id: openId, fields: { title: e.target.value } }));
  $("dDue").addEventListener("change", (e) => act({ op: "update", id: openId, fields: { due: e.target.value ? new Date(e.target.value).toISOString() : null } }));
  $("dAddSub").addEventListener("submit", (e) => {
    e.preventDefault();
    const title = $("dSubTitle").value.trim();
    if (!title) return;
    act({ op: "addSubtask", id: openId, title, difficulty: $("dSubDiff").value });
    $("dSubTitle").value = "";
  });
  $("dPop").onclick = async () => {
    const id = openId;
    closeDrawer();
    await popAnimation(id);
    act({ op: "pop", id });
  };
  $("dBreak").onclick = async () => {
    $("dBreak").textContent = "Thinking...";
    const res = await chrome.runtime.sendMessage({ kind: "breakdown", id: openId });
    $("dBreak").textContent = "Break it down";
    if (res && res.via && res.via !== "ai") toast(res.via.startsWith("template (") ? res.via : "Used a template. Add an API key in settings for AI steps.");
  };
  $("dRemove").onclick = () => { const id = openId; closeDrawer(); act({ op: "remove", id }); };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDrawer(); });
}

// ---------- add / settings ----------
function wireDialogs() {
  $("addBtn").onclick = () => { $("addForm").reset(); $("addDlg").showModal(); };
  $("addDlg").addEventListener("close", () => {
    if ($("addDlg").returnValue !== "ok") return;
    const f = new FormData($("addForm"));
    const title = String(f.get("title") || "").trim();
    if (!title) return;
    act({
      op: "add",
      fields: {
        title,
        type: f.get("type"),
        due: f.get("due") ? new Date(f.get("due")).toISOString() : null,
        url: f.get("url") || null,
        match: String(f.get("match") || "").split(",").map((s) => s.trim()).filter(Boolean),
      },
    });
  });

  $("settingsBtn").onclick = () => {
    const form = $("setForm");
    const s = state.settings;
    form.canvasHost.value = s.canvasHost || "";
    form.plEnabled.checked = !!s.plEnabled;
    form.anywhere.checked = !!s.anywhere;
    form.morningHour.value = s.morningHour ?? 8;
    form.aiKey.value = s.aiKey || "";
    form.aiModel.value = s.aiModel || "";
    const src = state.meta.sources || {};
    $("sourceStatus").textContent = Object.entries(src).map(([k, v]) => `${k}: ${v.ok ? `${v.count} items` : v.error}`).join(" · ");
    $("setDlg").showModal();
  };
  // The optional permission must be requested inside the click itself.
  $("setForm").anywhere.addEventListener("change", async (e) => {
    if (e.target.checked) {
      const granted = await chrome.permissions.request({ origins: ["https://*/*"] });
      if (!granted) e.target.checked = false;
    }
  });
  $("setDlg").addEventListener("close", async () => {
    if ($("setDlg").returnValue !== "ok") return;
    const form = $("setForm");
    const host = normalizeHost(form.canvasHost.value);
    await act({
      op: "settings",
      settings: {
        canvasHost: host,
        plEnabled: form.plEnabled.checked,
        morningHour: Number(form.morningHour.value) || 8,
        aiKey: form.aiKey.value.trim(),
        aiModel: form.aiModel.value.trim() || "claude-haiku-5-5",
      },
    });
    if (form.anywhere.checked !== !!state.settings.anywhere) {
      await chrome.runtime.sendMessage({ kind: "anywhere", enabled: form.anywhere.checked });
      if (!form.anywhere.checked) await chrome.permissions.remove({ origins: ["https://*/*"] }).catch(() => {});
    }
  });
  $("deleteAll").onclick = async () => {
    if (!confirm("Delete every bubble, setting and API key Clarity has stored? This can't be undone.")) return;
    await act({ op: "deleteAll" });
    await chrome.runtime.sendMessage({ kind: "anywhere", enabled: false });
    $("setDlg").close();
    toast("All data deleted.");
  };
  $("syncBtn").onclick = sync;
}

async function sync() {
  $("syncBtn").textContent = "Syncing...";
  $("syncBtn").disabled = true;
  try { await chrome.runtime.sendMessage({ kind: "sync" }); } finally {
    $("syncBtn").textContent = "Sync";
    $("syncBtn").disabled = false;
  }
}

// ---------- first run ----------
function wireWelcome() {
  const dlg = $("welcomeDlg");
  if (!dlg) return;
  const params = new URLSearchParams(location.search);
  if (!(params.get("welcome") || !state.meta.onboarded)) return;
  $("wHost").value = state.settings.canvasHost;
  dlg.showModal();
  $("wScan").onclick = async () => {
    const host = normalizeHost($("wHost").value);
    await act({ op: "settings", settings: { canvasHost: host } });
    $("wScan").textContent = "Scanning...";
    $("wScan").disabled = true;
    const res = await chrome.runtime.sendMessage({ kind: "sync" });
    state = await loadState();
    const w = weekSummary(state.bubbles);
    const lines = [`<div class="big">${w.dueThisWeek} due this week</div>`];
    if (w.overdue) lines.push(`<div>${w.overdue} already overdue: ${w.overdueTitles.map(esc).join(", ")}</div>`);
    if (w.nextDeadline) lines.push(`<div>Next up: ${esc(w.nextDeadline.title)} (${humanDue(w.nextDeadline.due)})</div>`);
    if (w.untouched) lines.push(`<div>${w.untouched} you haven't started.</div>`);
    const errs = [res?.canvas, res?.prairielearn].filter((r) => r && !r.ok).map((r) => r.error);
    if (errs.length) lines.push(`<div class="hint">${errs.map(esc).join(" · ")}. You can sync again later.</div>`);
    $("wResult").innerHTML = lines.join("");
    $("wScan").hidden = true;
    $("wDone").hidden = false;
  };
  $("wDone").onclick = async () => {
    await act({ op: "onboarded" });
    dlg.close();
    history.replaceState(null, "", location.pathname);
  };
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

function toast(msg) {
  const el = $("syncStatus");
  el.textContent = msg;
  setTimeout(() => renderSyncStatus(), 4000);
}

// ---------- boot ----------
(async () => {
  state = await loadState();
  if (!state) {
    await chrome.runtime.sendMessage({ kind: "action", action: { op: "settings", settings: {} } });
    state = await loadState();
  }
  wireDrawer();
  wireDialogs();
  render();
  wireWelcome();
  new ResizeObserver(() => render()).observe($("field"));
  setInterval(render, 60 * 1000); // bubbles grow as deadlines approach
})();
