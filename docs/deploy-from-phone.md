# Put StudyOS online using only your iPhone

No computer needed. You'll get your own StudyOS website, install it on your Home Screen like an app, and invite friends to chat. Takes about 15 minutes.

You need:
- A **GitHub** account that can see this repository.
- A **Google** account (for the free-to-start Gemini AI key).
- A **Render** account (hosting). Render's free plan has no permanent storage, so StudyOS uses its smallest paid plan plus a 1 GB disk. Check current prices at render.com/pricing before you start.

## 1. Get a Gemini AI key

1. In Safari, open **aistudio.google.com** and sign in with Google.
2. Tap **Get API key** → **Create API key**.
3. Tap **Copy**. Keep this tab open; you'll paste it in step 2.

## 2. Create your StudyOS server on Render

1. Open **dashboard.render.com** and sign up with **GitHub**. Allow Render to see the StudyOS repository.
2. Tap **New +** → **Blueprint**.
3. Choose the **StudyOS** repository and the branch with these changes (`main` once merged).
4. Render reads `render.yaml` and shows a service called **studyos**. When it asks for **GEMINI_API_KEY**, paste your key.
5. Tap **Apply** (or **Deploy Blueprint**) and wait until it says **Live**. The first build takes a few minutes.

## 3. Claim your server

1. In Render, open the **studyos** service → **Environment**.
2. Find **STUDYOS_SETUP_CODE**, reveal it, and copy it. This code proves you're the owner, so don't share it.
3. Tap the service's web address at the top (it ends in `.onrender.com`).
4. On **Set up StudyOS**, choose a username, your name, a password, and paste the setup code. Tap **Create owner account**.

You're in. Your account is the **owner**: you get the dashboard, timetable, and AI assistant.

## 4. Add it to your Home Screen

1. While StudyOS is open in **Safari**, tap the **Share** button.
2. Tap **Add to Home Screen** → **Add**.

Open StudyOS from the new icon. It runs full screen, like an app, with tabs along the bottom.

## 5. Invite friends

1. Send friends your StudyOS web address.
2. They open it, tap **New here? Create an account**, and sign up. No setup code is needed for them.
3. In **Friends**, type their username and tap **Add**. Once they accept, you can chat in **Chats**.

Friends only get Friends and Chats. They can't see your courses, deadlines, PDFs, or use your AI assistant.

## Using the AI assistant

Tap **Ask StudyOS** and talk normally, for example "plan my week" or "I finished the essay". For UNIPA, open UNIPA in Safari, select your timetable table, copy it, and paste it into the assistant. Tap the microphone on the iPhone keyboard to speak instead of typing.

## Good to know

- **Updates:** Render redeploys automatically when the branch changes. Your data stays on the disk.
- **Backups:** on a computer you can use Settings → backup. From a phone, Render's disk snapshots keep copies (see the service's Disks tab).
- **Forgot the setup code?** It's always in Render → studyos → Environment. It's only needed until the owner account exists.
- **AI errors?** Check that GEMINI_API_KEY is set correctly in Environment, then tap **Manual Deploy** → **Deploy latest commit**.
