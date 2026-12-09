// Bubble size = remaining work x urgency.
// Pure functions so they can be tested in Node and used in the extension.

export const WEIGHT = { easy: 1, medium: 2, hard: 3 };
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

export function remainingWork(bubble) {
  const subs = bubble.subtasks || [];
  if (subs.length === 0) return bubble.done ? 0 : WEIGHT[bubble.effort] || WEIGHT.medium;
  return subs.filter((s) => !s.done).reduce((n, s) => n + (WEIGHT[s.difficulty] || 1), 0);
}

export function totalWork(bubble) {
  const subs = bubble.subtasks || [];
  if (subs.length === 0) return WEIGHT[bubble.effort] || WEIGHT.medium;
  return subs.reduce((n, s) => n + (WEIGHT[s.difficulty] || 1), 0);
}

// Urgency rises as the deadline gets closer. Without a deadline it creeps up
// with time since the bubble was last touched, capped so it never dominates.
export function urgency(bubble, now = Date.now()) {
  if (bubble.due) {
    const hoursLeft = (new Date(bubble.due).getTime() - now) / HOUR;
    if (hoursLeft < 0) return 7.5; // overdue
    return 1 + 6 / (1 + hoursLeft / 24);
  }
  const touched = bubble.touchedAt || bubble.createdAt || now;
  const days = Math.max(0, (now - touched) / DAY);
  return 1 + Math.min(days, 14) / 7;
}

export function pointsFactor(bubble) {
  const p = Number(bubble.points) || 0;
  return 1 + Math.min(p, 100) / 200;
}

export function score(bubble, now = Date.now()) {
  if (bubble.done) return 0;
  return remainingWork(bubble) * urgency(bubble, now) * pointsFactor(bubble);
}

export function humanDue(due, now = Date.now()) {
  const ms = new Date(due).getTime() - now;
  if (ms < 0) {
    const d = Math.round(-ms / DAY);
    return d >= 1 ? `overdue by ${d} day${d === 1 ? "" : "s"}` : "overdue";
  }
  const h = ms / HOUR;
  if (h < 1) return "due in under an hour";
  if (h < 24) return `due in ${Math.round(h)} hour${Math.round(h) === 1 ? "" : "s"}`;
  const d = Math.round(h / 24);
  return `due in ${d} day${d === 1 ? "" : "s"}`;
}

// Plain reasons shown when you tap a bubble: "Big because ..."
export function reasons(bubble, now = Date.now()) {
  const out = [];
  if (bubble.due) out.push(humanDue(bubble.due, now));
  else {
    const touched = bubble.touchedAt || bubble.createdAt;
    if (touched) {
      const days = Math.floor((now - touched) / DAY);
      if (days >= 2) out.push(`untouched for ${days} days`);
    }
  }
  const subs = (bubble.subtasks || []).filter((s) => !s.done);
  if (subs.length) {
    const hard = subs.filter((s) => s.difficulty === "hard").length;
    out.push(`${subs.length} step${subs.length === 1 ? "" : "s"} left${hard ? ` (${hard} hard)` : ""}`);
  }
  if (Number(bubble.points) > 0) out.push(`worth ${bubble.points} pts`);
  return out;
}

// Rank open bubbles; the first one is "your one thing".
export function rank(bubbles, now = Date.now()) {
  return bubbles
    .filter((b) => !b.done && !b.suggested)
    .map((b) => ({ bubble: b, score: score(b, now) }))
    .sort((a, b) => b.score - a.score);
}

// Map scores to radii between min and max px on an absolute scale, so a bubble
// visibly shrinks when you finish a step even if it is still the biggest.
// ref is the score that earns the full radius (about 8 units of work due tomorrow).
export function radii(ranked, min = 38, max = 140, ref = 36) {
  return ranked.map((r) => {
    const rel = Math.min(1, Math.sqrt(Math.max(0, r.score) / ref));
    return Math.round(min + (max - min) * rel);
  });
}

// Finish line: nothing left that is due before the end of today.
export function clearForToday(bubbles, now = Date.now()) {
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  return !bubbles.some(
    (b) => !b.done && !b.suggested && b.due && new Date(b.due).getTime() <= end.getTime(),
  );
}
