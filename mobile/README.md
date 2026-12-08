# StudyOS for iPhone

A Flutter app for StudyOS: today's classes and deadlines, the StudyOS AI assistant, friends, and chat.
It connects to the StudyOS server running on your computer (see the main README).

## What's in it

- **Today**: today's classes, what's due (tick off assignments, with Undo), study sessions, weekly timetable.
- **Assistant**: the same agent as the web app. Type (or use the keyboard's dictation mic) in plain English or Japanese. Deletions wait for your Approve. Long pastes, such as a UNIPA timetable, are sent as an attachment automatically.
- **Friends**: add classmates by username, accept or decline requests, remove friends.
- **Chats**: one-to-one messages with friends, unread badges, and read receipts.

The first account created on a StudyOS server is its **owner** and sees Today and Assistant. Friends who create accounts on the same server see Friends and Chats only; they can't see your schedule or use your assistant.

## Run it on your iPhone

You need a Mac with Xcode and Flutter (3.50 or newer).

```bash
cd mobile
flutter pub get
open ios/Runner.xcworkspace
```

In Xcode, select the **Runner** target → **Signing & Capabilities** → choose your Apple ID team (a free account works for your own phone). Change the bundle identifier if Xcode asks (for example `com.yourname.studyos`). Plug in your iPhone, then:

```bash
flutter run --release
```

On first launch, enter your computer's address (shown as "Network" when StudyOS starts, for example `192.168.1.25:3000`, or your Tailscale HTTPS address) and create your account. Allow **Local Network** access when iOS asks.

Free Apple developer accounts re-sign apps every 7 days; use TestFlight with a paid account to share the app with friends.

## Develop

```bash
flutter analyze
flutter test
```
