# Snap Calories

A mobile-responsive web app: photograph your food, and **Claude** estimates the calories and
macros, logs them, and tracks intake over time. A one-tap **Advice** button reviews your recent
logs and goals and returns personalized, practical suggestions.

Built with **Next.js (App Router) + React + API routes**. The Anthropic API key lives on the
server (never in the browser); the two API routes proxy Claude for image analysis and advice.

## Requirements

- **Node.js 18.18+** (Next.js 15). This machine did not have Node installed, so the app has not
  been run/verified here — run it on a machine with Node.
- An **Anthropic API key** — https://console.anthropic.com/settings/keys

## Setup

```bash
cd "Calorie Tracker"
npm install
cp .env.local.example .env.local     # then edit .env.local and paste your key
npm run dev
```

Open http://localhost:3000

> Windows PowerShell: use `Copy-Item .env.local.example .env.local` instead of `cp`.

## How it works

| Piece | What it does |
|---|---|
| `app/page.tsx` | The whole client UI (4 tabbed views + settings). State persists in `localStorage`. |
| `app/api/analyze/route.ts` | Receives a downscaled base64 photo → calls Claude vision → returns `{name, items, totals, confidence, notes}`. |
| `app/api/advice/route.ts` | Receives a summary of recent logs + goals → returns markdown advice. |
| `lib/claude.ts` | Server-only Anthropic client, model allowlist, defensive JSON extraction. |
| `lib/nutrition.ts` | Pure helpers (date keys, daily sums, markdown→HTML). |

The model is chosen in **Settings** (default **Opus 4.8**; Sonnet 5 / Haiku 4.5 are cheaper options
for frequent use). The server validates the requested model against an allowlist.

## Views

- **Today** — calorie ring + protein/carbs/fat bars vs. your goals; today's meals (delete-able).
- **Add** — camera/upload → compressed client-side → Analyze → editable review card → Log it.
  Manual entry (no photo) is also supported.
- **Trends** — 7/30-day calorie bar chart with goal line + average macros (hand-drawn SVG).
- **Advice** — Claude's personalized guidance, cached with a timestamp.

## Notes

- Data is stored in your browser (`localStorage`) — single user, no database. Use **Export data**
  in Settings to back it up.
- `index.html` in this folder is a **standalone, no-build version** of the same app (it calls the
  Anthropic API directly from the browser with a pasted key). It's kept as a fallback and is not
  part of the Next.js app. The Next.js version is preferred because it keeps your key server-side.
