# StudyOS (iPhone app)

A free study app that installs on your iPhone's Home Screen. No computer, no App Store, no API keys.

**Open:** https://studyos-app-xk06.netlify.app → Safari **Share** → **Add to Home Screen**.

## What it does

- **Today:** today's classes, what's due (tap to finish, with undo), study sessions.
- **Plan:** deadlines, weekly classes (one-tap YGU/iCLA periods), and courses.
- **UNIPA one-tap import:** add a "Send to StudyOS" bookmark in Safari once (Settings → UNIPA one-tap button). On any UNIPA page, tap it, then **Import from UNIPA** in the Assistant, and your classes (with rooms), assignments, and exams are added. Your UNIPA password never leaves UNIPA, and nothing in UNIPA is changed.
- **Assistant:** talk normally ("plan my week", "I finished the essay", or paste your UNIPA timetable) and it does it. Deleting anything asks first. Free and built in; no key needed.
- **Rooms:** study with friends. Join with a 6-letter code, share a focus timer (25/5, 50/10, 90/15), room chat, and a music queue: paste YouTube / YouTube Music links, and everyone hears the same song.
- **Chats:** add friends by username, then message them (unread badges, read receipts).

Your courses and deadlines are saved **on your phone** (back them up in Settings). Only chat, rooms, and assistant requests go online. One free account (username + password) turns on the assistant, friends, chat, and rooms.

## How it runs (free)

- Static app + one Netlify Function (`netlify/functions/api.mts`) on Netlify's free plan.
- Accounts, friends, chat, and rooms are stored in **Netlify Blobs**, one record per fact so people never overwrite each other.
- The assistant uses Gemini through **Netlify AI Gateway** (no key; uses the plan's free credits), limited to signed-in users with a daily cap per person (`server/ai.ts`). Students can optionally add their own Gemini key in Settings.
- Music uses YouTube's official embedded player. iPhones need one tap on **Listen along** before sound plays, and audio pauses when the app is in the background.
- The free plan shows a "Powered by Netlify" badge; the app lifts its tab bar above it.

## Develop

```bash
npm install
npm run build
npm test                         # backend tests (accounts, friends, chat, rooms, AI limits)
PORT=8888 node server/dev-server.ts   # local server with in-memory storage
```

`src/unipa.ts` is a copy of `../lib/unipa.ts` so this folder deploys on its own; a test checks they match.
