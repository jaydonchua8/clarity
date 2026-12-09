// Runs on Canvas pages. Same-origin fallback for when the background fetch
// can't use the session cookie. Throttled to once every 10 minutes.
(async () => {
  const KEY = "clarity-canvas-last";
  const last = Number(sessionStorage.getItem(KEY) || 0);
  if (Date.now() - last < 10 * 60 * 1000) return;
  sessionStorage.setItem(KEY, String(Date.now()));
  const { plannerUrl, parseCanvasJson, plannerToItems, nextLink } = await import(chrome.runtime.getURL("src/core/canvas.js"));
  const host = location.host;
  let url = plannerUrl(host);
  const items = [];
  try {
    for (let page = 0; url && page < 10; page++) {
      const res = await fetch(url, { credentials: "same-origin", headers: { Accept: "application/json" } });
      if (!res.ok) return;
      items.push(...plannerToItems(parseCanvasJson(await res.text()), host));
      url = nextLink(res.headers.get("link"));
    }
    chrome.runtime.sendMessage({ kind: "canvasData", items });
  } catch (_) { /* not logged in or not a Canvas page */ }
})();
