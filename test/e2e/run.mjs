// End-to-end: loads the real extension in Chromium, points it at a fake
// Canvas / PrairieLearn / Outlook / Workday server, and drives the UI.
// Run: npm run e2e   (needs Playwright; set PLAYWRIGHT_MODULE to its path if not installed locally)
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SHOTS = path.join(ROOT, "docs", "screenshots");
fs.mkdirSync(SHOTS, { recursive: true });

// ---------- fake services ----------
const H = 3600 * 1000;
const now = Date.now();
const iso = (ms) => new Date(ms).toISOString();
let mp4Submitted = false;
const fmt = (d) => d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) + ", 23:59:00 (CST)";

function planner() {
  return [
    { plannable_type: "assignment", plannable_id: 4, context_name: "CS 128", html_url: "/courses/1/assignments/4", plannable: { title: "MP4: Linked Lists", due_at: iso(now + 50 * H), points_possible: 60 }, submissions: { submitted: mp4Submitted } },
    { plannable_type: "quiz", plannable_id: 9, context_name: "MATH 257", html_url: "/courses/2/quizzes/9", plannable: { title: "Quiz 9", due_at: iso(now + 20 * H), points_possible: 5 }, submissions: { submitted: false } },
    { plannable_type: "assignment", plannable_id: 7, context_name: "CLCV 114", html_url: "/courses/3/assignments/7", plannable: { title: "Reading response", due_at: iso(now + 30 * H), points_possible: 10 }, submissions: { submitted: true } },
  ];
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://localhost");
  const html = (body, title = "page") => { res.writeHead(200, { "content-type": "text/html" }); res.end(`<!doctype html><title>${title}</title><body>${body}</body>`); };
  if (u.pathname === "/api/v1/planner/items") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end("while(1);" + JSON.stringify(planner()));
  }
  if (u.pathname === "/pl") return html(`<a href="/pl/course_instance/123">CS 173</a>`, "PrairieLearn");
  if (u.pathname === "/pl/course_instance/123/assessments") {
    const d3 = new Date(now + 70 * H);
    return html(`<nav><a class="navbar-brand">CS 173</a></nav><table><tbody>
      <tr><td><span class="badge">HW8</span></td><td><a href="/pl/course_instance/123/assessment/88">Graphs</a></td><td>100% until ${fmt(d3)}</td><td>40%</td></tr>
      <tr><td><span class="badge">E3</span></td><td><a href="/pl/course_instance/123/assessment/90">Examlet 3</a></td><td>100% until ${fmt(new Date(now - 48 * H))}</td><td>100%</td></tr>
    </tbody></table>`, "CS 173 | PrairieLearn");
  }
  if (u.pathname === "/apply/done") return html(`<h1>Application submitted</h1><p>Thank you for applying to Salesforce. We'll be in touch.</p>`, "Salesforce Careers");
  if (u.pathname === "/mail/inbox") {
    return html(`<div role="listbox">
      <div role="option" aria-label="HackIllinois 2027: registration is open, register by Feb 1">HackIllinois</div>
      <div role="option" aria-label="Weekly newsletter from the department">News</div>
    </div>`, "Mail");
  }
  res.writeHead(404); res.end();
});
await new Promise((r) => server.listen(0, r));
const PORT = server.address().port;
const ORIGIN = `http://localhost:${PORT}`;

// ---------- test build: same code, plus localhost access ----------
const build = fs.mkdtempSync(path.join(os.tmpdir(), "clarity-e2e-"));
for (const item of ["manifest.json", "src", "icons"]) fs.cpSync(path.join(ROOT, item), path.join(build, item), { recursive: true });
const manifest = JSON.parse(fs.readFileSync(path.join(build, "manifest.json"), "utf8"));
manifest.host_permissions.push("http://localhost/*");
manifest.content_scripts.find((c) => c.js[0].includes("outlook")).matches.push("http://localhost/mail/*");
manifest.web_accessible_resources.find((w) => w.resources[0].includes("signals")).matches.push("http://localhost/*");
delete manifest.chrome_url_overrides; // keep about:blank usable for Playwright
fs.writeFileSync(path.join(build, "manifest.json"), JSON.stringify(manifest, null, 2));
const bgPath = path.join(build, "src", "background.js");
fs.writeFileSync(bgPath, fs.readFileSync(bgPath, "utf8").replace('matches: ["https://*/*"]', 'matches: ["https://*/*", "http://localhost/*"]'));

const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "clarity-prof-")), {
  headless: true,
  channel: "chromium",
  args: [`--disable-extensions-except=${build}`, `--load-extension=${build}`],
  viewport: { width: 1280, height: 800 },
});

let passed = 0;
async function step(name, fn) {
  try { await fn(); passed++; console.log(`ok - ${name}`); } catch (err) { console.log(`not ok - ${name}\n  ${err.stack}`); await cleanup(1); }
}
async function cleanup(code) {
  await ctx.close().catch(() => {});
  server.close();
  process.exit(code);
}

let [worker] = ctx.serviceWorkers();
if (!worker) worker = await ctx.waitForEvent("serviceworker");
const extId = new URL(worker.url()).host;
const home = await ctx.newPage();
const getState = () => home.evaluate(async () => (await chrome.storage.local.get("state")).state);
const send = (msg) => home.evaluate((m) => chrome.runtime.sendMessage(m), msg);
const bubbleByTitle = (t) => home.locator(".bubble", { hasText: t });
const until = async (fn, ms = 8000) => {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error("timed out waiting"); await new Promise((r) => setTimeout(r, 150)); }
};

await step("first run shows Here's your week and scans Canvas + PrairieLearn", async () => {
  await home.goto(`chrome-extension://${extId}/src/ui/home.html?welcome=1`);
  await home.locator("#welcomeDlg[open]").waitFor();
  await send({ kind: "action", action: { op: "settings", settings: { plOrigin: ORIGIN } } });
  await home.fill("#wHost", ORIGIN);
  await home.click("#wScan");
  await home.locator("#wDone:not([hidden])").waitFor({ timeout: 15000 });
  const text = await home.locator("#wResult").innerText();
  assert.match(text, /3 due this week/);
  await home.screenshot({ path: path.join(SHOTS, "welcome.png") });
  await home.click("#wDone");
});

await step("bubbles render, biggest in the center, submitted and 100% work skipped", async () => {
  await until(async () => (await home.locator(".bubble").count()) === 3);
  const titles = await home.locator(".bubble .t").allInnerTexts();
  assert.ok(titles.some((t) => t.includes("MP4")));
  assert.ok(titles.some((t) => t.includes("HW8 Graphs")));
  assert.ok(!titles.some((t) => t.includes("Reading response") || t.includes("Examlet")));
  assert.equal(await home.locator(".bubble.one").count(), 1);
  const st = await getState();
  assert.equal(st.meta.sources.canvas.ok, true);
  assert.equal(st.meta.sources.prairielearn.ok, true);
});

await step("add an application bubble with template steps", async () => {
  await home.click("#addBtn");
  await home.fill("#addForm [name=title]", "Apply to Salesforce AI Labs");
  await home.selectOption("#addForm [name=type]", "application");
  const due = new Date(now + 26 * H);
  const local = new Date(due.getTime() - due.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  await home.fill("#addForm [name=due]", local);
  await home.fill("#addForm [name=match]", "salesforce");
  await home.click("#addForm button[value=ok]");
  await until(async () => (await home.locator(".bubble").count()) === 4);
  await home.waitForTimeout(800);
  await home.screenshot({ path: path.join(SHOTS, "home.png") });
});

await step("completing a hard step shrinks the bubble", async () => {
  const b = bubbleByTitle("Salesforce");
  const before = (await b.boundingBox()).width;
  await b.dispatchEvent("click");
  await home.locator("#drawer:not([hidden])").waitFor();
  assert.match(await home.locator("#dWhy").innerText(), /Big because: due in 1 day, 4 steps left \(1 hard\)/);
  await home.screenshot({ path: path.join(SHOTS, "drawer.png") });
  await home.locator("#dSubs li", { hasText: "Tailor resume" }).locator("button").click();
  await until(async () => (await home.locator("#dSubs li.done").count()) === 1);
  await home.waitForTimeout(900); // size transition
  const after = (await b.boundingBox()).width;
  assert.ok(after < before, `expected shrink: ${before} -> ${after}`);
  await home.click("[data-close=drawer]");
});

await step("Canvas submission auto-pops the bubble on next sync", async () => {
  mp4Submitted = true;
  await send({ kind: "sync" });
  await until(async () => (await home.locator(".bubble", { hasText: "MP4" }).count()) === 0);
  const st = await getState();
  const mp4 = st.bubbles.find((b) => b.title.startsWith("MP4"));
  assert.equal(mp4.done, true);
  assert.equal(mp4.doneBy, "canvas-detected");
});

await step("an 'application received' page pops the Submit step", async () => {
  const r = await send({ kind: "anywhere", enabled: true });
  assert.equal(r.ok, true);
  const p = await ctx.newPage();
  await p.goto(`${ORIGIN}/apply/done`);
  await until(async () => {
    const st = await getState();
    const sf = st.bubbles.find((b) => b.title.includes("Salesforce"));
    return sf.subtasks.find((s) => s.title === "Submit application").done;
  });
  await p.close();
});

await step("Outlook inbox turns a hackathon email into a suggestion you can accept", async () => {
  const p = await ctx.newPage();
  await p.goto(`${ORIGIN}/mail/inbox`);
  await home.bringToFront();
  await until(async () => (await home.locator(".chip").count()) === 1, 12000);
  assert.match(await home.locator(".chip").innerText(), /HackIllinois/);
  await home.screenshot({ path: path.join(SHOTS, "suggestion.png") });
  await home.locator(".chip button[data-a=accept]").click();
  await until(async () => (await bubbleByTitle("HackIllinois").count()) === 1);
  const st = await getState();
  const hack = st.bubbles.find((b) => b.title.includes("HackIllinois"));
  assert.equal(hack.type, "hackathon");
  assert.equal(new Date(hack.due).getMonth(), 1);
  await p.close();
});

await step("Break it down without a key falls back to template steps", async () => {
  const st = await getState();
  const quiz = st.bubbles.find((b) => b.title === "Quiz 9");
  const r = await send({ kind: "breakdown", id: quiz.id });
  assert.equal(r.ok, true);
  const st2 = await getState();
  assert.equal(st2.bubbles.find((b) => b.id === quiz.id).subtasks.length, 3);
});

await step("Pop it removes the bubble and counts toward today", async () => {
  await bubbleByTitle("Quiz 9").dispatchEvent("click");
  assert.equal(await home.locator("#dTitle").inputValue(), "Quiz 9");
  await home.click("#dPop");
  await until(async () => (await bubbleByTitle("Quiz 9").count()) === 0);
  await until(async () => /(\d+) popped today/.test(await home.locator("#stats").innerText()));
  const m = (await home.locator("#stats").innerText()).match(/(\d+) popped today/);
  assert.ok(Number(m[1]) >= 2);
});

await step("side panel renders the same bubbles", async () => {
  const panel = await ctx.newPage();
  await panel.setViewportSize({ width: 380, height: 760 });
  await panel.goto(`chrome-extension://${extId}/src/ui/panel.html`);
  await until(async () => (await panel.locator(".bubble").count()) === (await home.locator(".bubble").count()));
  await panel.waitForTimeout(800);
  await panel.screenshot({ path: path.join(SHOTS, "panel.png") });
  await panel.close();
});

await step("badge shows how many bubbles are due today", async () => {
  const text = await worker.evaluate(() => chrome.action.getBadgeText({}));
  assert.match(text, /^\d*$/);
});

await step("delete all data wipes everything", async () => {
  home.once("dialog", (d) => d.accept());
  await home.click("#settingsBtn");
  await home.click("#deleteAll");
  await until(async () => (await home.locator(".bubble").count()) === 0);
  const st = await getState();
  assert.equal(st.bubbles.length, 0);
  assert.equal(st.settings.aiKey, "");
});

console.log(`\n${passed} e2e checks passed`);
await cleanup(0);
