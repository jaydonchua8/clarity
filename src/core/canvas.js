// Canvas intake. Uses the student's own logged-in session (no API token needed).
// Endpoint: GET /api/v1/planner/items — the same call Canvas's own planner makes.

export const DEFAULT_CANVAS_HOST = "canvas.illinois.edu";
const TASK_TYPES = new Set(["assignment", "quiz", "discussion_topic", "wiki_page", "planner_note", "assessment_request"]);

// Canvas prefixes JSON with "while(1);" to block JSON hijacking.
export function parseCanvasJson(text) {
  return JSON.parse(String(text).replace(/^while\(1\);/, ""));
}

// "https://canvas.illinois.edu/courses" -> "canvas.illinois.edu". Local http origins are kept (tests).
export function normalizeHost(input) {
  const raw = String(input || "").trim();
  if (!raw) return DEFAULT_CANVAS_HOST;
  if (/^http:\/\/(localhost|127\.0\.0\.1)/.test(raw)) return new URL(raw).origin;
  return raw.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
}

// Accepts "canvas.illinois.edu" or a full origin like "http://localhost:8080" (tests).
export function canvasOrigin(host) {
  return String(host).includes("://") ? String(host).replace(/\/$/, "") : `https://${host}`;
}

export function plannerUrl(host, now = Date.now()) {
  const start = new Date(now - 14 * 24 * 3600 * 1000).toISOString();
  const end = new Date(now + 45 * 24 * 3600 * 1000).toISOString();
  return `${canvasOrigin(host)}/api/v1/planner/items?start_date=${encodeURIComponent(start)}&end_date=${encodeURIComponent(end)}&per_page=100`;
}

// Next page from a Link header: <...>; rel="next"
export function nextLink(linkHeader) {
  if (!linkHeader) return null;
  for (const part of linkHeader.split(",")) {
    const m = part.match(/<([^>]+)>;\s*rel="next"/);
    if (m) return m[1];
  }
  return null;
}

export function isCompleted(item) {
  const s = item.submissions;
  if (item.planner_override && item.planner_override.marked_complete) return true;
  if (s && typeof s === "object" && (s.submitted || s.excused)) return true;
  if (item.plannable_type === "planner_note" && item.plannable && item.plannable.workflow_state === "done") return true;
  return false;
}

export function plannerToItems(items, host) {
  const out = [];
  for (const it of items || []) {
    if (!TASK_TYPES.has(it.plannable_type)) continue;
    const p = it.plannable || {};
    const due = p.due_at || p.todo_date || it.plannable_date || null;
    const url = it.html_url ? (it.html_url.startsWith("http") ? it.html_url : `${canvasOrigin(host)}${it.html_url}`) : null;
    const missing = !!(it.submissions && it.submissions.missing);
    out.push({
      source: "canvas",
      sourceId: `${it.plannable_type}:${it.plannable_id}`,
      type: "assignment",
      title: p.title || p.name || "Canvas item",
      course: it.context_name || null,
      due,
      url,
      points: p.points_possible ?? null,
      effort: effortFromPoints(p.points_possible),
      completed: isCompleted(it),
      missing,
    });
  }
  return out;
}

export function effortFromPoints(points) {
  const p = Number(points) || 0;
  if (p >= 50) return "hard";
  if (p >= 10) return "medium";
  return "easy";
}
