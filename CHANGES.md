# What changed (branch `claude/optimistic-fermi-cn1a7q`)

This branch has four big updates to StudyOS. They are listed from newest to oldest.
If you only want to use the app, start with **1**.

---

## 1. Free iPhone app with study rooms and an AI that needs no key (newest)

**Folder:** `pocket/` · **Live:** https://studyos-app-xk06.netlify.app

**How to install:** open the link in Safari, tap **Share**, then **Add to Home Screen**. No computer, no App Store, no payment.

**What you get**
- **StudyOS signs in to UNIPA for you (newest):** in **Assistant**, tap **Sync UNIPA**. The first time, enter your UNIPA address (copy it from Safari on the page where you type your ID and password), your ID, and your password. StudyOS then signs in, reads your timetable, assignments, notices, grades, attendance, and files, and the assistant adds them. Next time, one tap, or just ask "check UNIPA for new assignments".
  - Your login is saved **only on your phone** (not in backups) and is used just for that sign-in. The server never stores it.
  - It only **reads** UNIPA. It never submits anything except the sign-in and never presses logout or delete.
  - It **won't work** if your UNIPA login goes through Microsoft or asks for a 2-step code. Then use the one-tap button below.
  - Remove it anytime: Settings → UNIPA → StudyOS signs in for you → Forget my UNIPA login.
- **Professor mode:** turn it on in Settings to get a **Teach** tab.
  - Create a class and share its code; students join from Today → School classes.
  - Take attendance by **swiping photo cards like Tinder**: right = present, left = absent, up = late, with undo. Each swipe is saved instantly.
  - See a by-student report, export it as CSV, and post notes and files (up to 3 MB) for students.
  - The assistant can do it for you: "mark everyone present except Ken", "who missed 3 classes?".
  - Students see the notes and their own attendance.
  - Photos: students add their own in Settings, or the professor adds them.
- **Attendance with UNIPA's photos (no data leaves UNIPA):** on UNIPA's class list page that shows student photos, tap **Send to StudyOS → Take attendance**. A swipe deck opens **on top of UNIPA** using UNIPA's own photos. Afterwards, **Fill UNIPA's attendance form** ticks 出席/欠席/遅刻 for each student; check it and press UNIPA's own save button yourself. You can also tap **Copy for StudyOS** to send names and statuses (never photos) to your StudyOS class via Teach → **Import from UNIPA**.
- **UNIPA "Copy all":** the Send to StudyOS button can now read **every** UNIPA section in one tap: timetable, assignments, notices, grades, attendance, syllabus, and materials, plus a list of files. It never follows logout links or submits anything. *Already added the bookmark? Copy the new code from Settings → UNIPA one-tap button and paste it into your bookmark again.*
- **UNIPA one-tap import:** add a **Send to StudyOS** bookmark in Safari once (Settings → UNIPA one-tap button). On a UNIPA page (timetable, assignments, notices), tap it → **Copy for StudyOS** → in the app, **Assistant → Import from UNIPA**. The assistant adds your classes (with rooms and YGU/iCLA times), assignments, and exams. Your UNIPA password never leaves UNIPA, and nothing in UNIPA is changed.
- **Today:** today's classes, what's due (tap the circle to finish, with Undo), and study sessions.
- **Plan:** deadlines, weekly classes (one-tap buttons for YGU or iCLA periods), and courses.
- **Assistant:** talk normally, for example "plan my week", "I finished the essay", or paste your UNIPA timetable, and it does the work. It asks before deleting anything. It's free and built in; you don't need a key.
- **Rooms (new):** study together. Friends join with a 6-letter code. A shared focus timer (25/5, 50/10, 90/15), room chat, and a **music queue**: anyone pastes a YouTube or YouTube Music link, and everyone hears the same song.
- **Chats and Friends:** add friends by username and message them, with unread badges and "Read" receipts.

**Good to know**
- Your courses and deadlines are saved **on your phone**. Use **Settings → Back up** now and then.
- One free account (just a username and password) turns on the assistant, friends, chat, and rooms.
- The built-in AI allows 150 requests per person per day. You can add your own Gemini key in Settings if you ever need more.
- Music pauses when the app is closed or the phone is locked (an iPhone limit).
- The free hosting plan shows a "Powered by Netlify" badge. The app keeps its tabs above it.

**How it works (technical):** a React app plus one Netlify Function (`pocket/netlify/functions/api.mts`). Accounts, friends, chat, and rooms are stored in Netlify Blobs. The AI is Gemini through Netlify AI Gateway, so no key is needed. Run the tests with `cd pocket && npm test`.

---

## 2. Full StudyOS online with sign-in

**Files:** `app/(workspace)`, `app/(social)`, `app/login`, `lib/auth.ts`, `render.yaml`, `docs/deploy-from-phone.md`

- The main StudyOS website now has **sign-in**. The first account becomes the **owner** and sees everything. Other people who sign up only get Friends and Chats.
- New **Friends** and **Chats** pages, plus a phone-style bottom tab bar.
- It can be installed on the Home Screen, and it can be hosted on Render (paid plan) with `render.yaml`.
- **Security:** a setup code protects the owner account, every page and action checks who you are, and Next.js was updated to **16.4.6** to fix known security problems.

> If you run StudyOS on your own computer, you'll now see a sign-in page. Create your account there first; the first account is the owner.

---

## 3. Flutter iPhone app (optional)

**Folder:** `mobile/`

A native iPhone app built with Flutter. It has Today, Assistant, Friends, and Chats screens and connects to the StudyOS server. Building it needs a **Mac with Xcode** and an Apple Developer account to install. For most people, the free app in **1** is easier.

---

## 4. Smart AI agent and YGU UNIPA import (first update)

**Files:** `lib/agent/`, `lib/ai/tool-calling.ts`, `components/study-agent.tsx`, `lib/unipa.ts`

- An **"Ask StudyOS"** assistant on every page. It understands plain English or Japanese and does tasks itself: plans study sessions, adds or moves classes and deadlines, reads your PDFs, and saves notes. There are no fixed commands to learn.
- Deleting anything always waits for you to tap **Approve**.
- **UNIPA:** attach a saved UNIPA page or paste the timetable, and the agent turns periods into real YGU or iCLA times and imports your classes. The parser understands formats like 月曜, 2限, and 金3.
- Works with Ollama, OpenAI, Anthropic, or Gemini.

---

## Getting these changes

These changes are on the branch `claude/optimistic-fermi-cn1a7q`, not on `main` yet.

To try them on a computer:

```bash
git clone -b claude/optimistic-fermi-cn1a7q https://github.com/raymayplay/StudyOS.git
```

To put them into `main`, open a pull request from this branch on GitHub and merge it.
