# Weekly Planner

[中文](README.md) · **English**

A weekly planner I built for myself. The left column is **what you meant to do**, the
right is **what you actually did**, and at the end of the week it tells you where the
hours went.

No AI scheduling, no notifications, no nagging, no sign-in. It is a paper planner that
happens to be electronic, with all data stored locally in your browser.

| Week | Day | Habits | Stats |
|---|---|---|---|
| ![Week](docs/screenshots/week.png) | ![Day](docs/screenshots/day.png) | ![Habits](docs/screenshots/habits.png) | ![Stats](docs/screenshots/stats.png) |

> Everything in the screenshots is made-up sample data.

The app is bilingual — it follows your browser language and can be switched in the gear
menu.

---

# For people who want to use it

## What it does

- **Two columns per day**: Plan on the left, Actual on the right. You never rewrite the
  plan; you just log what happened, and the gap between them is visible at a glance.
- **To-dos can be “scheduled”**: write “groceries, 40–60 min” and one tap drops it into
  the first gap of the day that fits. If nothing fits, it tells you how many minutes
  short you are.
- **Habit tracking**: one row per habit, one column per day, tap to cycle 100 / 50 / 0.
- **Stats**: totals by category (sleep / work / study / daily life / relax / health),
  daily averages, min and max, weekly trend, and CSV export for a spreadsheet.
- **Works offline on a phone**: add it to your home screen and it behaves like an app —
  full screen, its own icon, completely offline.
- **Local storage & JSON backup**: everything stays in your browser’s `localStorage`;
  export or import a JSON backup in Settings whenever you want to keep a copy or switch
  devices.

What it deliberately **does not** do: no notifications, no due-date reminders, no
priority sorting. Things you would forget without a nudge — filing taxes, a certificate
expiring — belong in a calendar or a notes app. This one answers “did I do these today,
and where did the time go”. It records; it does not remind.

## Is there something I can just download and run?

No — it is a **web app**, not a program you install, so there is no `.exe` and nothing
in an app store. The upside is that there are no versions, updates or OS requirements
to worry about.

All data lives locally in your browser (`localStorage`), so there is **no account, no
database, and no server to maintain**. Host the static site anywhere for free (Vercel,
Cloudflare Pages, Netlify, GitHub Pages) or run it locally on your computer.

## Set up your own copy (about 1 minute)

It is a pure static site — **no database and no environment variables**.

### Option 1: deploy to Vercel (recommended)

Click this button to copy the repo to your GitHub account and deploy it straight away:

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fleeqcn%2Fweekly-planner&project-name=weekly-planner&repository-name=weekly-planner)

A minute later Vercel gives you a URL like `https://weekly-planner-xxx.vercel.app`.
Open it and start using it — nothing else to configure.

> You can also deploy it to Cloudflare Pages, Netlify, or GitHub Pages with build
> command `npm run build` and output directory `dist`.

### Option 2: run it locally

Install [Node.js](https://nodejs.org) and run:

```bash
npm install
npm run dev
```

Open the local URL printed in the terminal.

## Add it to your phone’s home screen

Open your URL in the phone browser:

- **iPhone**: Safari → Share → Add to Home Screen
- **Android**: Chrome → menu → Install app

After that it opens full screen, like an installed app, and works **completely
offline**.

## Questions people ask

**Does it cost anything?**
No. It is a static web app with no backend or database, so free static hosting costs
nothing and never pauses due to inactivity.

**Where does my data live? Can anyone else see it?**
Everything lives in your own browser’s `localStorage` and **never leaves your device**.
Nobody (including the author) can see your data.

**What if I switch devices or clear browser data?**
Because everything is stored locally, it does not sync automatically between devices,
and **clearing browser site data will wipe your records**. Open the gear menu →
**Settings → Local data** to:

- **Export backup (JSON)**: save all templates, schedules, habit logs and stats history
  to a JSON file.
- **Import backup**: restore that JSON file on another browser or device.
- **Load sample data**: try the interface pre-filled with sample templates and habits;
  clear it whenever you are ready to start fresh.

**I forgot how something works.**
Open the gear menu in the top-right corner and tap **Help** — every gesture and feature
is documented in whichever language the app is showing.

**Can I change it to suit me?**
Yes — MIT licence, do what you like. Developer notes are below.

---

# For developers

```bash
npm install
npm run dev      # pure client-side app on localStorage, no env vars needed
npx oxlint src/  # lint
npm run build    # static bundle in dist/
```

## Local storage & backups

All application data is stored in `localStorage` under a single key,
`weekly-planner:data`, managed by `src/lib/repo/local.js`. It holds seven collections:
`templates`, `schedule_entries`, `habits_log`, `weekly_focus`, `special_days`,
`categories`, and `daily_rollup`.

A few small UI preferences live in separate keys (`weekly-planner:lang`,
`weekly-planner:view`, `weekly-planner:hints`, `weekly-planner:stats-start`).

Notes on the local storage layer:

- **Legacy migration**: if an earlier `weekly-planner:mock` key exists and
  `weekly-planner:data` does not, it is migrated automatically on startup.
- **Quota-friendly**: detailed `schedule_entries` are rolled up into `daily_rollup` and
  pruned after 28 days (`RETENTION_DAYS = 28`), while `daily_rollup`, `habits_log`, and
  templates stay forever. Years of daily use stay well under the browser’s ~5 MB
  `localStorage` limit.
- **Multi-tab sync**: listens to `window`’s `storage` event so edits in another tab of
  the same browser reload automatically.
- **JSON backup & restore**: Settings → Local data exports a full JSON snapshot
  (running `syncRollups` first), validates and imports backups, loads optional sample
  data (`src/lib/sampleSeed.js`), or clears all data.

## Internationalisation

- UI strings go through `tr('中文原文')` in `src/lib/i18n.js` — the Chinese source
  string *is* the key, so a missing translation falls back to Chinese instead of
  breaking, and the code stays readable.
- Strings with a value in the middle use `pick(() => zh, () => en)`.
- The help page is not translated string by string: `HelpZh.jsx` and `HelpEn.jsx` are
  written separately, because a sentence-by-sentence translation of a whole document
  reads badly in both languages.
- Language follows `navigator.language` on first run and can be changed in the gear
  menu.

## Design notes

The long-form notes — why the timeline draws actual for finished entries and plan for
unfinished ones, why deletion leaves a tombstone, why the palette was measured rather
than picked, how the stats rollup survives the 28-day purge — are in the
**[Chinese README](README.md)**, which is the working document for this project. They
have not been translated; if you are digging into the code and need one of them in
English, open an issue and I will translate that section.

## Licence

[MIT](LICENSE). Use it, change it, ship it; no warranty.
