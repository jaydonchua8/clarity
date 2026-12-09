// Runs on PrairieLearn assessment pages. Reads what the student already sees
// and sends it to the background so bubbles update (and pop at 100%).
(async () => {
  if (!/\/pl\/course_instance\/\d+\/assessments/.test(location.pathname)) return;
  const { parseAssessmentsPage } = await import(chrome.runtime.getURL("src/core/prairielearn.js"));
  const send = () => {
    const items = parseAssessmentsPage(document, location.href);
    if (items.length) chrome.runtime.sendMessage({ kind: "plPage", items });
  };
  send();
})();
