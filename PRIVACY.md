# Privacy

Clarity runs entirely in your browser. There is no Clarity server and no account.

**What it reads**
- Canvas: your planner items (titles, due dates, points, submission status) through your existing Canvas login.
- PrairieLearn: assessment names, due dates and scores from the assessments pages you're logged into.
- Outlook on the web: the sender, subject and preview of messages visible in your message list, only while the Outlook tab is open. Message bodies are not read.
- Any site, only if you turn on "Detect application pages on any site": the page text is checked for phrases like "Thank you for applying". Nothing is stored except which bubble was popped.

**What it stores**
Your bubbles, steps and settings in `chrome.storage.local` on your device.

**What it sends**
Nothing, unless you add an Anthropic API key and use "Break it down". Then the bubble's title, course, type and due date are sent to Anthropic's API with your key.

**Deleting**
Settings → "Delete all my data" removes every bubble, setting and key, and turns off the optional permission. Removing the extension also removes everything.
