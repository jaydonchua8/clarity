import { test } from "node:test";
import assert from "node:assert/strict";
import { score, remainingWork, urgency, rank, radii, reasons, clearForToday } from "../src/core/sizing.js";
import { createBubble, mergeSynced, toggleSubtask, stats, weekSummary, keywordsFor } from "../src/core/model.js";
import { plannerToItems, parseCanvasJson, nextLink, isCompleted } from "../src/core/canvas.js";
import { parsePlDate, parseScore } from "../src/core/prairielearn.js";
import { isConfirmation, classifyIntake, matchBubble, emailSignal, extractDate } from "../src/core/signals.js";
import { parseBreakdown, aiBreakdown, breakdownPrompt } from "../src/core/ai.js";
import { initialState, reduce } from "../src/core/state.js";
import { pack } from "../src/core/layout.js";

const NOW = new Date("2026-12-08T12:00:00").getTime();
const H = 3600 * 1000;
const iso = (ms) => new Date(ms).toISOString();

test("completing a subtask shrinks the bubble by its weight", () => {
  const b = createBubble({ title: "Apply to Two Sigma", type: "application", due: iso(NOW + 72 * H) }, NOW);
  assert.equal(remainingWork(b), 3 + 2 + 2 + 1);
  const before = score(b, NOW);
  toggleSubtask(b, b.subtasks[0].id, NOW); // hard
  assert.equal(remainingWork(b), 5);
  assert.ok(score(b, NOW) < before);
});

test("bubbles grow as the deadline approaches, without undoing work", () => {
  const b = createBubble({ title: "x", type: "project", due: iso(NOW + 5 * 24 * H) }, NOW);
  toggleSubtask(b, b.subtasks[0].id, NOW);
  const monday = score(b, NOW);
  const wednesday = score(b, NOW + 4 * 24 * H);
  assert.ok(wednesday > monday);
  assert.equal(b.subtasks[0].done, true);
});

test("done subtasks never come back", () => {
  const b = createBubble({ title: "x", type: "project" }, NOW);
  toggleSubtask(b, b.subtasks[0].id, NOW);
  toggleSubtask(b, b.subtasks[0].id, NOW);
  assert.equal(b.subtasks[0].done, true);
});

test("finishing the last subtask pops the bubble", () => {
  const b = createBubble({ title: "Go to info session", type: "event" }, NOW);
  const r = toggleSubtask(b, b.subtasks[0].id, NOW);
  assert.equal(r.popped, true);
  assert.equal(b.done, true);
});

test("overdue beats due next week; no-deadline creeps up but stays capped", () => {
  const overdue = createBubble({ title: "a", type: "assignment", due: iso(NOW - H) }, NOW);
  const later = createBubble({ title: "b", type: "assignment", due: iso(NOW + 7 * 24 * H) }, NOW);
  assert.ok(urgency(overdue, NOW) > urgency(later, NOW));
  const project = createBubble({ title: "c", type: "project" }, NOW - 60 * 24 * H);
  assert.equal(urgency(project, NOW), 3);
});

test("rank puts the biggest in the center and radii scale from it", () => {
  const a = createBubble({ title: "small", type: "event", due: iso(NOW + 10 * 24 * H) }, NOW);
  const b = createBubble({ title: "big", type: "application", due: iso(NOW + 20 * H) }, NOW);
  const r = rank([a, b], NOW);
  assert.equal(r[0].bubble.title, "big");
  const rs = radii(r, 30, 140);
  assert.ok(rs[0] > rs[1] && rs[0] <= 140);
  assert.ok(rs[1] >= 30);
  // Finishing a step shrinks even the biggest bubble.
  const before = radii(rank([b], NOW), 30, 140)[0];
  toggleSubtask(b, b.subtasks[0].id, NOW);
  assert.ok(radii(rank([b], NOW), 30, 140)[0] < before);
});

test("reasons explain the size in plain words", () => {
  const b = createBubble({ title: "MP4", type: "assignment", due: iso(NOW + 49 * H), points: 50 }, NOW);
  const r = reasons(b, NOW);
  assert.ok(r.includes("due in 2 days"));
  assert.ok(r.some((x) => x.startsWith("3 steps left (1 hard)")));
  assert.ok(r.includes("worth 50 pts"));
});

test("clear for today once nothing due today is open", () => {
  const b = createBubble({ title: "x", type: "event", due: iso(NOW + 2 * H) }, NOW);
  assert.equal(clearForToday([b], NOW), false);
  b.done = true;
  assert.equal(clearForToday([b], NOW), true);
});

test("canvas planner items become bubbles; submitted ones are completed", () => {
  const raw = 'while(1);' + JSON.stringify([
    { plannable_type: "assignment", plannable_id: 1, context_name: "CS 128", html_url: "/courses/1/assignments/1", plannable: { title: "MP4", due_at: "2026-12-10T05:59:00Z", points_possible: 60 }, submissions: { submitted: false, missing: false } },
    { plannable_type: "quiz", plannable_id: 2, context_name: "MATH 257", html_url: "/courses/2/quizzes/2", plannable: { title: "Quiz 9", due_at: "2026-12-09T05:59:00Z", points_possible: 5 }, submissions: { submitted: true } },
    { plannable_type: "announcement", plannable_id: 3, plannable: { title: "Hi" } },
  ]);
  const items = plannerToItems(parseCanvasJson(raw), "canvas.illinois.edu");
  assert.equal(items.length, 2);
  assert.equal(items[0].url, "https://canvas.illinois.edu/courses/1/assignments/1");
  assert.equal(items[0].effort, "hard");
  assert.equal(items[1].completed, true);
  assert.equal(isCompleted({ planner_override: { marked_complete: true } }), true);
  assert.equal(nextLink('<https://x/a?page=2>; rel="next", <https://x/a?page=9>; rel="last"'), "https://x/a?page=2");
});

test("synced submission auto-pops; done work never comes back", () => {
  const first = [{ source: "canvas", sourceId: "assignment:1", title: "MP4", type: "assignment", due: iso(NOW + 24 * H), completed: false }];
  let { bubbles, popped } = mergeSynced([], first, NOW);
  assert.equal(bubbles.length, 1);
  assert.equal(popped.length, 0);
  ({ bubbles, popped } = mergeSynced(bubbles, [{ ...first[0], completed: true }], NOW + H));
  assert.equal(popped.length, 1);
  assert.equal(bubbles[0].done, true);
  assert.equal(bubbles[0].doneBy, "canvas-detected");
  ({ bubbles, popped } = mergeSynced(bubbles, [{ ...first[0], completed: false }], NOW + 2 * H));
  assert.equal(bubbles[0].done, true);
  // Items already done before we ever saw them are not added.
  ({ bubbles } = mergeSynced(bubbles, [{ source: "canvas", sourceId: "quiz:9", title: "old", completed: true }], NOW));
  assert.equal(bubbles.length, 1);
});

test("user title edits survive a resync", () => {
  const item = { source: "canvas", sourceId: "a:1", title: "Canvas name", completed: false };
  let { bubbles } = mergeSynced([], [item], NOW);
  bubbles[0].title = "My name";
  bubbles[0].userTitle = true;
  ({ bubbles } = mergeSynced(bubbles, [item], NOW));
  assert.equal(bubbles[0].title, "My name");
});

test("prairielearn dates and scores parse", () => {
  const d = new Date(parsePlDate("100% until Fri, Dec 12, 23:59:00 (CST)", NOW));
  assert.equal(d.getMonth(), 11);
  assert.equal(d.getDate(), 12);
  assert.equal(d.getHours(), 23);
  const jan = new Date(parsePlDate("until Mon, Jan 5, 10:00:00", NOW));
  assert.equal(jan.getFullYear(), 2027);
  assert.equal(parseScore("100% until Dec 12 ... 85%"), 85);
  assert.equal(parseScore("Not started"), null);
});

test("confirmation and intake classification", () => {
  assert.ok(isConfirmation("Thank you for applying to Salesforce"));
  assert.ok(isConfirmation("We've received your application for Software Engineering Intern"));
  assert.ok(isConfirmation("You're registered for HackIllinois 2027"));
  assert.ok(!isConfirmation("Apply by Dec 12 for our internship"));
  assert.equal(classifyIntake("HackIllinois registration is open"), "hackathon");
  assert.equal(classifyIntake("Applications close Dec 15 for our Summer internship"), "application");
  assert.equal(classifyIntake("Your weekly newsletter"), null);
});

test("confirmation matches the right bubble by keywords", () => {
  const sf = createBubble({ title: "Apply to Salesforce AI Labs", type: "application", match: ["salesforce"] }, NOW);
  const ts = createBubble({ title: "Apply to Two Sigma", type: "application" }, NOW);
  assert.deepEqual(keywordsFor("Apply to Two Sigma"), ["two", "sigma"]);
  assert.equal(matchBubble([sf, ts], "Thank you for applying", "salesforce.wd12.myworkdayjobs.com"), sf);
  assert.equal(matchBubble([sf, ts], "Two Sigma: application received", ""), ts);
  assert.equal(matchBubble([sf, ts], "Thank you for applying to Citadel", ""), null);
});

test("email signals: confirmation vs suggestion with a due date", () => {
  const c = emailSignal({ subject: "Thank you for applying!", sender: "Salesforce" }, NOW);
  assert.equal(c.kind, "confirm");
  const s = emailSignal({ id: "1", subject: "HackIllinois: register by Feb 1", preview: "" }, NOW);
  assert.equal(s.kind, "suggest");
  assert.equal(s.item.type, "hackathon");
  assert.equal(new Date(s.item.due).getMonth(), 1);
  assert.equal(new Date(extractDate("due 12/15", NOW)).getDate(), 15);
  assert.equal(emailSignal({ subject: "lunch?" }, NOW), null);
});

test("reducer: confirm pops the submit step, then the whole bubble", () => {
  const s = initialState();
  reduce(s, { op: "add", fields: { title: "Apply to Salesforce", type: "application", match: ["salesforce"] } }, NOW);
  const b = s.bubbles[0];
  const r1 = reduce(s, { op: "confirm", text: "Thank you for applying", host: "salesforce.wd12.myworkdayjobs.com" }, NOW);
  assert.equal(r1.events[0].type, "subtaskPopped");
  assert.equal(b.subtasks.find((x) => /Submit/.test(x.title)).done, true);
  assert.equal(b.done, false);
  const ev = reduce(s, { op: "add", fields: { title: "Info session", type: "other", match: ["imc"] } }, NOW);
  const r2 = reduce(s, { op: "confirm", text: "You're registered: IMC info session" }, NOW);
  assert.equal(r2.events[0].type, "popped");
  assert.ok(ev);
});

test("reducer: suggestions are deduped, accept adds steps, dismiss hides", () => {
  const s = initialState();
  const item = { type: "hackathon", title: "HackIllinois", source: "outlook", sourceId: "x", suggested: true };
  reduce(s, { op: "suggest", item }, NOW);
  reduce(s, { op: "suggest", item }, NOW);
  assert.equal(s.bubbles.length, 1);
  assert.equal(rank(s.bubbles, NOW).length, 0);
  reduce(s, { op: "accept", id: s.bubbles[0].id }, NOW);
  assert.equal(s.bubbles[0].suggested, false);
  assert.ok(s.bubbles[0].subtasks.length > 0);
  reduce(s, { op: "dismiss", id: s.bubbles[0].id }, NOW);
  assert.equal(rank(s.bubbles, NOW).length, 0);
});

test("reducer: delete all wipes bubbles, settings and key", () => {
  const s = initialState();
  reduce(s, { op: "settings", settings: { aiKey: "sk-ant-x" } }, NOW);
  reduce(s, { op: "add", fields: { title: "x" } }, NOW);
  reduce(s, { op: "deleteAll" }, NOW);
  assert.equal(s.bubbles.length, 0);
  assert.equal(s.settings.aiKey, "");
});

test("stats: pops today and streak", () => {
  const day = 24 * H;
  const bs = [0, 1, 2].map((i) => { const b = createBubble({ title: `t${i}`, type: "other" }, NOW); b.done = true; b.doneAt = NOW - i * day; return b; });
  assert.deepEqual(stats(bs, NOW), { popsToday: 1, streak: 3 });
  const w = weekSummary([createBubble({ title: "a", type: "assignment", due: iso(NOW + day), source: "canvas" }, NOW)], NOW);
  assert.equal(w.dueThisWeek, 1);
  assert.equal(w.nextDeadline.title, "a");
});

test("AI breakdown: parses JSON, validates difficulty, calls the API correctly", async () => {
  const parsed = parseBreakdown('Sure: {"subtasks":[{"title":"Open the spec","difficulty":"easy"},{"title":"Write tests","difficulty":"weird"}]}');
  assert.deepEqual(parsed, [{ title: "Open the spec", difficulty: "easy" }, { title: "Write tests", difficulty: "medium" }]);
  assert.throws(() => parseBreakdown("no json"));
  let sent;
  const fetchImpl = async (url, opts) => {
    sent = { url, opts };
    return { ok: true, json: async () => ({ content: [{ type: "text", text: '{"subtasks":[{"title":"Start","difficulty":"easy"}]}' }] }) };
  };
  const out = await aiBreakdown({ title: "MP4", course: "CS 128" }, { apiKey: "k", fetchImpl });
  assert.equal(out[0].title, "Start");
  assert.equal(sent.url, "https://api.anthropic.com/v1/messages");
  assert.equal(sent.opts.headers["x-api-key"], "k");
  assert.ok(breakdownPrompt({ title: "MP4", course: "CS 128" }).includes("CS 128"));
});

test("layout: no overlaps, everything inside the field", () => {
  const rs = [140, 90, 80, 70, 60, 50, 50, 40, 40, 30, 30, 30];
  const spots = pack(rs, 1200, 700, 10);
  const inField = spots.filter((p) => !p.overflow);
  assert.equal(spots[0].x, 600);
  for (const p of inField) {
    assert.ok(p.x - p.r >= 0 && p.x + p.r <= 1200 && p.y - p.r >= 0 && p.y + p.r <= 700);
  }
  for (let i = 0; i < inField.length; i++) for (let j = i + 1; j < inField.length; j++) {
    const a = inField[i], b = inField[j];
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r + 9.99);
  }
  assert.equal(inField.length, rs.length);
});
