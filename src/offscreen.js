import { parseAssessmentsPage, parseHomePage } from "./core/prairielearn.js";

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.target !== "offscreen") return false;
  const doc = new DOMParser().parseFromString(msg.html, "text/html");
  if (msg.kind === "plHome") reply(parseHomePage(doc, new URL(msg.url).origin));
  else if (msg.kind === "plAssessments") reply(parseAssessmentsPage(doc, msg.url));
  else reply(null);
  return false;
});
