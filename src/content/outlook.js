// Runs on Outlook on the web. Reads the visible message list (sender, subject,
// preview) so confirmations pop bubbles and deadlines become suggestions.
// Nothing leaves the browser.
(() => {
  const seen = new Set();
  let timer = null;

  function rows() {
    return document.querySelectorAll("[role='option'][aria-label], [data-convid][aria-label], div[role='listitem'][aria-label]");
  }

  function scan() {
    const emails = [];
    for (const row of rows()) {
      const label = row.getAttribute("aria-label") || "";
      const id = row.getAttribute("data-convid") || label.slice(0, 160);
      if (!label || seen.has(id)) continue;
      seen.add(id);
      emails.push({ id: `outlook:${id}`, sender: "", subject: label, preview: row.textContent.slice(0, 300) });
    }
    if (emails.length) chrome.runtime.sendMessage({ kind: "emails", emails });
  }

  const observer = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(scan, 1500);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  setTimeout(scan, 3000);
})();
