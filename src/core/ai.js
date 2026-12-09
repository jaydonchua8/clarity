// "Break it down": turn a bubble into 3-5 small subtasks with difficulty.
// Uses the student's own Anthropic API key if set; otherwise falls back to templates.

export const DEFAULT_MODEL = "claude-haiku-5-5";

export function breakdownPrompt(bubble) {
  return [
    "Break this task into 3 to 5 concrete subtasks a college student can start right now.",
    "Each subtask should take under 90 minutes. The first one should be the smallest possible start.",
    'Reply with JSON only: {"subtasks":[{"title":"...","difficulty":"easy|medium|hard"}]}',
    "",
    `Task: ${bubble.title}`,
    bubble.course ? `Course: ${bubble.course}` : "",
    bubble.type ? `Type: ${bubble.type}` : "",
    bubble.due ? `Due: ${bubble.due}` : "",
  ].filter(Boolean).join("\n");
}

export function parseBreakdown(text) {
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) throw new Error("No JSON in response");
  const data = JSON.parse(m[0]);
  const list = Array.isArray(data.subtasks) ? data.subtasks : [];
  const out = list
    .map((s) => ({
      title: String(s.title || "").trim().slice(0, 120),
      difficulty: ["easy", "medium", "hard"].includes(s.difficulty) ? s.difficulty : "medium",
    }))
    .filter((s) => s.title)
    .slice(0, 6);
  if (!out.length) throw new Error("Empty breakdown");
  return out;
}

export async function aiBreakdown(bubble, { apiKey, model = DEFAULT_MODEL, fetchImpl = fetch }) {
  const res = await fetchImpl("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model,
      max_tokens: 400,
      messages: [{ role: "user", content: breakdownPrompt(bubble) }],
    }),
  });
  if (!res.ok) throw new Error(`Anthropic API ${res.status}`);
  const data = await res.json();
  const text = (data.content || []).map((c) => c.text || "").join("");
  return parseBreakdown(text);
}
