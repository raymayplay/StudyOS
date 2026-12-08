# StudyOS (iPhone app)

A free study app that installs on your iPhone's Home Screen. No computer, no App Store, no API keys.

**Open:** https://studyos-app-xk06.netlify.app → Safari **Share** → **Add to Home Screen**.

## What it does

- **Today:** today's classes, what's due (tap to finish, with undo), study sessions.
- **Plan:** deadlines, weekly classes (one-tap YGU/iCLA periods), and courses.
- **Professor mode (Settings):** adds a **Teach** tab. Create a class and share its code; students join from Today → School classes. **Swipe attendance** works on photo cards: right = present, left = absent, up = late, with undo. Each swipe is saved instantly. You also get a by-student report, CSV export, and notes or files (up to 3 MB) for students. The assistant can do it too: "mark everyone present except Ken", "who missed 3 classes?". Students add their own profile photo in Settings, or the professor adds one per student.
- **Attendance on UNIPA's own photo list:** professors tap Send to StudyOS on UNIPA's class list → **Take attendance**, swipe UNIPA's photos, then let it tick UNIPA's attendance form (they press UNIPA's save button) and/or copy names and statuses to StudyOS. Photos are never copied or uploaded.
- **StudyOS signs in to UNIPA for you (newest):** save your UNIPA address, ID, and password once (Settings → UNIPA → StudyOS signs in for you, or tap **Sync UNIPA** in the Assistant). After that, **Sync UNIPA** or just asking "check UNIPA for new assignments" makes StudyOS's server sign in, read your timetable, assignments, notices, grades, attendance, and file list, and the assistant adds them. The login stays on your phone (not in backups) and is sent only for that one sign-in; the server never stores or logs it. The server only reads (GET) pages, never submits anything except UNIPA's sign-in form, never follows logout/delete/submit links, only talks to https `*.ac.jp` addresses, and allows 30 syncs per person per day. It **won't work** if your UNIPA uses a Microsoft/single sign-on page or a 2-step code; use the one-tap button then. Code: `server/unipaSync.ts`, tested against a fake UNIPA in `tests/unipa-login.test.mjs`.
- **UNIPA one-tap import:** add a "Send to StudyOS" bookmark in Safari once (Settings → UNIPA one-tap button). On any UNIPA page, tap it and choose **Copy all of UNIPA** (it follows the menu to the timetable, assignments, notices, grades, attendance, syllabus and materials pages, and lists any files) or **Copy this page**. Then tap **Import from UNIPA** in the Assistant, and your classes (with rooms), assignments, and exams are added. Your UNIPA password never leaves UNIPA, and nothing in UNIPA is changed.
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
