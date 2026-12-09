// PrairieLearn intake. PrairieLearn has no student API, so we read the
// assessments page the student already sees. Works on a live Document
// (content script / offscreen DOMParser) and in tests.

export const PL_HOST = "us.prairielearn.com";
export const PL_ORIGIN = `https://${PL_HOST}`;

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

// Parses "100% until Fri, Dec 12, 23:59:00 (CST)" style text into an ISO date.
// Year is inferred: the nearest future-or-recent occurrence relative to now.
export function parsePlDate(text, now = Date.now()) {
  const m = String(text).match(/until\s+(?:[A-Za-z]{3},\s*)?([A-Za-z]{3})\s+(\d{1,2})(?:,\s*(\d{4}))?,?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  const mon = MONTHS[m[1].toLowerCase()];
  if (mon === undefined) return null;
  const day = Number(m[2]);
  const nowD = new Date(now);
  let year = m[3] ? Number(m[3]) : nowD.getFullYear();
  let d = new Date(year, mon, day, Number(m[4]), Number(m[5]), Number(m[6] || 0));
  if (!m[3] && d.getTime() < now - 180 * 24 * 3600 * 1000) d = new Date(year + 1, mon, day, Number(m[4]), Number(m[5]), Number(m[6] || 0));
  return d.toISOString();
}

export function parseScore(text) {
  const m = String(text).match(/(\d{1,3}(?:\.\d+)?)\s*%/g);
  if (!m) return null;
  // The score column is the last percentage in the row; the credit column comes first.
  return Number(m[m.length - 1].replace("%", "").trim());
}

// doc: Document of /pl/course_instance/<id>/assessments
export function parseAssessmentsPage(doc, pageUrl, now = Date.now()) {
  const ciMatch = String(pageUrl).match(/course_instance\/(\d+)/);
  const ci = ciMatch ? ciMatch[1] : "0";
  const courseEl = doc.querySelector("nav .navbar-brand, .navbar-brand, nav [data-testid='course-title']");
  const course = (courseEl && courseEl.textContent.trim()) || (doc.title || "").split("|")[0].trim() || "PrairieLearn";
  const items = [];
  const rows = doc.querySelectorAll("table tbody tr");
  for (const row of rows) {
    const link = row.querySelector("a[href*='/assessment/']");
    if (!link) continue;
    const href = link.getAttribute("href");
    const idMatch = href.match(/assessment\/(\d+)/);
    const text = row.textContent.replace(/\s+/g, " ");
    const due = parsePlDate(text, now);
    const scoreCell = row.querySelector("td:last-child");
    const score = parseScore(scoreCell ? scoreCell.textContent : text);
    const badge = row.querySelector(".badge");
    const label = badge ? badge.textContent.trim() : "";
    items.push({
      source: "prairielearn",
      sourceId: `${ci}:${idMatch ? idMatch[1] : href}`,
      type: "assignment",
      title: `${label ? label + " " : ""}${link.textContent.trim()}`.trim(),
      course,
      due,
      url: new URL(href, pageUrl).toString(),
      points: null,
      effort: /exam|quiz/i.test(label + link.textContent) ? "hard" : "medium",
      completed: score !== null && score >= 100,
      score,
    });
  }
  return items;
}

// Home page (/pl) lists course instances the student is enrolled in.
export function parseHomePage(doc, origin = PL_ORIGIN) {
  const links = doc.querySelectorAll("a[href*='/pl/course_instance/']");
  const ids = new Set();
  for (const a of links) {
    const m = a.getAttribute("href").match(/course_instance\/(\d+)/);
    if (m) ids.add(m[1]);
  }
  return [...ids].map((id) => `${origin}/pl/course_instance/${id}/assessments`);
}
