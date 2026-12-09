// Optional: runs on any https page once the student turns on
// "detect applications anywhere". Looks for "application received" style
// confirmation screens (Workday, Greenhouse, Lever, Handshake, Devpost...).
(async () => {
  if (window.__clarityConfirm) return;
  window.__clarityConfirm = true;
  const { isConfirmation } = await import(chrome.runtime.getURL("src/core/signals.js"));
  let reported = false;

  function check() {
    if (reported || !document.body) return;
    const text = document.body.innerText.slice(0, 20000);
    if (!isConfirmation(text)) return;
    reported = true;
    const snippet = text.replace(/\s+/g, " ").slice(0, 1500);
    chrome.runtime.sendMessage({ kind: "confirmPage", text: `${document.title} ${snippet}`, host: location.hostname });
  }

  check();
  // Single-page apps (Workday) swap content without reloading. Throttled.
  let pending = false;
  const observer = new MutationObserver(() => {
    if (pending || reported) return;
    pending = true;
    setTimeout(() => { pending = false; check(); }, 2000);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  setTimeout(() => observer.disconnect(), 10 * 60 * 1000);
})();
