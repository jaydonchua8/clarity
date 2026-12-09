# Clarity

One clear thing to do.

Clarity is a Chrome extension that turns your school and recruiting work into bubbles. The biggest bubble sits in the center and is the thing to do right now. Bubbles pop on their own when you actually finish: a Canvas submission goes through, a PrairieLearn assessment hits 100%, or an "application received" email or page shows up.

Canvas notifications, calendars and to-do apps tell you what exists. They don't tell you what to do right now, so they turn into noise. Clarity answers "what do I do now?" without you having to think about it.

![Home](docs/screenshots/home.png)

## What it does

- **Bubbles instead of tabs.** Your new tab page and the side panel show your work as bubbles. Size = remaining work × urgency.
- **One thing in the center.** The biggest bubble is your next thing. Tap any bubble to see why it's that big ("due in 2 days, 3 steps left (1 hard)").
- **Steps shrink the bubble.** Each bubble has steps weighted easy / medium / hard. Finishing a step shrinks the bubble right away. As the deadline gets closer, the bubble grows back. Finished work never comes back.
- **Zero-setup intake.**
  - Canvas, through your existing login (the same planner call Canvas makes itself).
  - PrairieLearn, by reading the assessments pages you're already logged into.
  - Outlook on the web: emails about hackathons, application deadlines and events show up as suggestions you can add with one tap.
  - Manual bubbles for internship applications, hackathons, events, class registration and projects, with steps filled in.
- **Auto-pop.** Submitted on Canvas, 100% on PrairieLearn, or a confirmation email or page ("Thank you for applying", "You're registered") that matches the bubble's company or event.
- **Finish line.** When nothing else is due today, Clarity tells you you're clear for today.
- **Break it down.** One tap turns a vague bubble into small steps. Uses Claude if you add your own Anthropic API key, templates otherwise.
- **Morning brief.** A notification each morning with your one thing.
- **Trust.** Everything is stored in your browser. "Delete all my data" really deletes it. Optional permissions (like detecting application pages on any site) are only requested when you turn them on.

| First run | Why it's big | Side panel |
|---|---|---|
| ![Welcome](docs/screenshots/welcome.png) | ![Drawer](docs/screenshots/drawer.png) | ![Panel](docs/screenshots/panel.png) |

## Install

1. [Download the zip](https://github.com/jaydonchua8/clarity/archive/refs/heads/main.zip) and unzip it.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick the unzipped folder.
3. Make sure you're logged into Canvas and PrairieLearn in Chrome, then click **Scan my week**.

Using a different school? Put your Canvas address (for example `yourschool.instructure.com`) in Settings.

## How sizing works

```
size = remaining work × urgency × points factor

remaining work = sum of open step weights (easy 1, medium 2, hard 3)
urgency        = 1 + 6 / (1 + hours_left / 24)       with a deadline (7.5 if overdue)
               = 1 + min(days_untouched, 14) / 7      without one
points factor  = 1 + min(points, 100) / 200           Canvas point value
```

Radii use an absolute scale, so even the center bubble visibly shrinks when you finish a step.

## Project layout

```
manifest.json          MV3 manifest
src/background.js      service worker: the only writer of state; sync, alarms, notifications
src/core/              pure logic, tested in Node
  sizing.js            size, urgency, ranking, "why it's big", finish line
  model.js             bubbles, step templates, merging synced items, stats
  state.js             reducer for every action
  canvas.js            Canvas planner intake
  prairielearn.js      PrairieLearn page parsing
  signals.js           confirmation and intake detection for emails and pages
  ai.js                "Break it down" with the Anthropic API
  layout.js            circle packing
src/content/           Canvas, PrairieLearn, Outlook, and optional confirmation-page scripts
src/offscreen.*        DOM parsing for PrairieLearn pages fetched in the background
src/ui/                new tab home, side panel, drawer, dialogs
test/core.test.mjs     unit tests
test/e2e/run.mjs       loads the real extension in Chromium against fake Canvas, PrairieLearn, Outlook and Workday
```

## Develop

```
npm test        # 21 unit tests
npm run e2e     # 12 end-to-end checks in headless Chromium (needs Playwright)
npm run zip     # dist/clarity-<version>.zip
```

## Roadmap

- Learn from browsing history what you actually work on and avoid, so bubbles you keep putting off break themselves into a smaller first step
- Classmates: see who in your class is working right now and a feed of real completions
- Gradescope, Handshake and Devpost intake
- Microsoft Graph for Outlook so mail is read even when the tab is closed

See [PRIVACY.md](PRIVACY.md) for exactly what Clarity reads and stores.
