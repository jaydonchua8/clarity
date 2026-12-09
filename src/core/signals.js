// Completion and intake signals from email subjects and web pages.

const CONFIRM_PATTERNS = [
  /thank(s| you) for (applying|your application|your interest)/i,
  /application (has been )?(received|submitted|complete)/i,
  /we('ve| have) received your (application|submission)/i,
  /your application (to|for) .* (was|has been) (received|submitted)/i,
  /successfully (submitted|applied|registered)/i,
  /(registration|rsvp) (is )?(confirmed|complete)/i,
  /you('re| are) (registered|signed up|going)/i,
  /submission (received|confirmed)/i,
  /you applied/i,
];

const INTAKE_PATTERNS = [
  { re: /hackathon|devpost|hack ?day|\bhack(?!ed\b|ing\b|er)[a-z]{3,}|[a-z]+hacks\b/i, type: "hackathon" },
  { re: /(apply|applications?) (by|due|close|deadline)|deadline to apply|internship|new grad|recruiting|coding challenge|online assessment|hackerrank|codesignal/i, type: "application" },
  { re: /register by|rsvp|info session|career fair|workshop|event/i, type: "event" },
  { re: /registration (opens|time|window)|time ticket|add\/drop/i, type: "class" },
];

export function isConfirmation(text) {
  return CONFIRM_PATTERNS.some((re) => re.test(String(text)));
}

export function classifyIntake(text) {
  if (isConfirmation(text)) return null;
  for (const { re, type } of INTAKE_PATTERNS) if (re.test(String(text))) return type;
  return null;
}

// Find the open bubble a confirmation refers to: a bubble whose match keywords
// appear in the text or hostname. Requires at least one keyword hit; prefers
// the bubble with the most hits, then the nearest deadline.
export function matchBubble(bubbles, text, host = "") {
  const hay = `${String(text).toLowerCase()} ${String(host).toLowerCase()}`;
  let best = null;
  for (const b of bubbles) {
    if (b.done || b.suggested) continue;
    if (!["application", "hackathon", "event", "class", "other"].includes(b.type)) continue;
    const hits = (b.match || []).filter((k) => k && hay.includes(k)).length;
    if (!hits) continue;
    const due = b.due ? new Date(b.due).getTime() : Infinity;
    if (!best || hits > best.hits || (hits === best.hits && due < best.due)) best = { bubble: b, hits, due };
  }
  return best ? best.bubble : null;
}

// Pull a likely deadline out of an email preview: "due Dec 12", "by 12/12", "deadline: December 12".
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export function extractDate(text, now = Date.now()) {
  const s = String(text);
  let m = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?/i);
  let d = null;
  const year = new Date(now).getFullYear();
  if (m) {
    const mon = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
    d = new Date(m[3] ? Number(m[3]) : year, mon, Number(m[2]), 23, 59);
  } else if ((m = s.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) {
    let y = m[3] ? Number(m[3]) : year;
    if (y < 100) y += 2000;
    d = new Date(y, Number(m[1]) - 1, Number(m[2]), 23, 59);
  }
  if (!d || isNaN(d)) return null;
  if (!m[3] && d.getTime() < now - 30 * 24 * 3600 * 1000) d.setFullYear(d.getFullYear() + 1);
  return d.toISOString();
}

// Turn an email (subject + preview + sender) into a suggestion or a confirmation.
export function emailSignal(email, now = Date.now()) {
  const text = `${email.subject || ""} ${email.preview || ""}`;
  if (isConfirmation(text)) return { kind: "confirm", text: `${email.sender || ""} ${text}` };
  const type = classifyIntake(text);
  if (!type) return null;
  return {
    kind: "suggest",
    item: {
      type,
      title: (email.subject || "").slice(0, 90) || "From your inbox",
      due: extractDate(text, now),
      source: "outlook",
      sourceId: email.id || `${email.sender}|${email.subject}`,
      suggested: true,
      match: [],
    },
  };
}
