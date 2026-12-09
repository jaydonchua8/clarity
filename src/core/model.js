// Bubble model: creation, templates, merging synced items, popping, stats.

export const TYPES = ["assignment", "application", "hackathon", "event", "class", "project", "other"];

export const TEMPLATES = {
  application: [
    ["Tailor resume", "hard"],
    ["Write the \"why us\" answer", "medium"],
    ["Submit application", "medium"],
    ["Send a follow-up", "easy"],
  ],
  hackathon: [
    ["Register", "easy"],
    ["Find a team", "medium"],
    ["Pick an idea", "medium"],
  ],
  event: [["Sign up", "easy"]],
  class: [
    ["Check requirements", "easy"],
    ["Register for the section", "medium"],
  ],
  project: [
    ["Define the scope", "medium"],
    ["Build v1", "hard"],
    ["Ship it", "medium"],
  ],
  assignment: [
    ["Read the spec", "easy"],
    ["Do the work", "hard"],
    ["Submit", "easy"],
  ],
  other: [],
};

let counter = 0;
export function uid(prefix = "b") {
  counter = (counter + 1) % 1e6;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function makeSubtasks(type) {
  return (TEMPLATES[type] || []).map(([title, difficulty]) => ({
    id: uid("s"),
    title,
    difficulty,
    done: false,
  }));
}

export function createBubble(fields, now = Date.now()) {
  const type = TYPES.includes(fields.type) ? fields.type : "other";
  const b = {
    id: fields.id || uid(),
    type,
    title: String(fields.title || "").trim() || "Untitled",
    due: fields.due || null,
    url: fields.url || null,
    course: fields.course || null,
    points: fields.points ?? null,
    effort: fields.effort || "medium",
    source: fields.source || "manual",
    sourceId: fields.sourceId || null,
    match: (fields.match || []).map((m) => String(m).toLowerCase()).filter(Boolean),
    subtasks: fields.subtasks || (fields.withTemplate === false ? [] : makeSubtasks(type)),
    suggested: !!fields.suggested,
    done: false,
    doneAt: null,
    doneBy: null,
    createdAt: now,
    touchedAt: now,
  };
  if (!b.match.length) b.match = keywordsFor(b.title);
  return b;
}

const STOP = new Set([
  "the", "a", "an", "and", "of", "for", "to", "in", "at", "on", "apply", "application",
  "intern", "internship", "summer", "software", "engineer", "engineering", "swe", "2026",
  "2027", "2028", "role", "program", "with", "my",
]);
export function keywordsFor(title) {
  return String(title)
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .slice(0, 4);
}

// Merge freshly synced items (Canvas, PrairieLearn) into the stored list.
// User edits (subtasks, title tweaks) are kept; due dates and completion come from the source.
// Returns { bubbles, popped } where popped lists bubbles that just completed at the source.
export function mergeSynced(existing, incoming, now = Date.now()) {
  const byKey = new Map(existing.map((b) => [`${b.source}:${b.sourceId}`, b]));
  const popped = [];
  const out = existing.slice();
  for (const item of incoming) {
    const key = `${item.source}:${item.sourceId}`;
    const cur = byKey.get(key);
    if (!cur) {
      if (item.completed) continue; // already done before we ever saw it
      const b = createBubble({ ...item, withTemplate: false }, now);
      out.push(b);
      byKey.set(key, b);
      continue;
    }
    if (cur.done) continue; // done work never comes back
    cur.due = item.due ?? cur.due;
    cur.url = item.url || cur.url;
    cur.points = item.points ?? cur.points;
    cur.course = item.course || cur.course;
    if (!cur.userTitle) cur.title = item.title || cur.title;
    if (item.completed) {
      pop(cur, `${item.source}-detected`, now);
      popped.push(cur);
    }
  }
  return { bubbles: out, popped };
}

export function pop(bubble, by = "you", now = Date.now()) {
  if (bubble.done) return bubble;
  bubble.done = true;
  bubble.doneAt = now;
  bubble.doneBy = by;
  for (const s of bubble.subtasks || []) if (!s.done) { s.done = true; s.doneAt = now; }
  return bubble;
}

// Completing the last open subtask pops the bubble.
export function toggleSubtask(bubble, subId, now = Date.now()) {
  const s = (bubble.subtasks || []).find((x) => x.id === subId);
  if (!s || bubble.done) return { bubble, popped: false };
  if (s.done) return { bubble, popped: false }; // done work never comes back
  s.done = true;
  s.doneAt = now;
  bubble.touchedAt = now;
  const allDone = bubble.subtasks.every((x) => x.done);
  if (allDone) pop(bubble, "you", now);
  return { bubble, popped: allDone };
}

export function dayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Stats: pops today and streak of consecutive days with at least one pop.
export function stats(bubbles, now = Date.now()) {
  const days = new Set(bubbles.filter((b) => b.doneAt).map((b) => dayKey(b.doneAt)));
  for (const b of bubbles) for (const s of b.subtasks || []) if (s.doneAt) days.add(dayKey(s.doneAt));
  const today = dayKey(now);
  const popsToday = bubbles.filter((b) => b.doneAt && dayKey(b.doneAt) === today).length;
  let streak = 0;
  let cursor = new Date(now);
  if (!days.has(today)) cursor.setDate(cursor.getDate() - 1); // today not started yet
  while (days.has(dayKey(cursor.getTime()))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return { popsToday, streak };
}

// "Here's your week" summary for the first screen.
export function weekSummary(bubbles, now = Date.now()) {
  const week = now + 7 * 24 * 3600 * 1000;
  const open = bubbles.filter((b) => !b.done && !b.suggested);
  const dueThisWeek = open.filter((b) => b.due && new Date(b.due).getTime() <= week && new Date(b.due).getTime() >= now);
  const overdue = open.filter((b) => b.due && new Date(b.due).getTime() < now);
  const untouched = open.filter((b) => b.source !== "manual" && !(b.subtasks || []).some((s) => s.done));
  const nextDeadline = dueThisWeek.slice().sort((a, b) => new Date(a.due) - new Date(b.due))[0] || null;
  return {
    dueThisWeek: dueThisWeek.length,
    overdue: overdue.length,
    overdueTitles: overdue.map((b) => b.title).slice(0, 3),
    untouched: untouched.length,
    nextDeadline: nextDeadline ? { title: nextDeadline.title, due: nextDeadline.due } : null,
  };
}
