import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Download, ExternalLink, GraduationCap, LogOut, Upload } from "lucide-react";

import { api, signOut } from "../social";
import { photoToDataUrl } from "../files";
import { DEFAULT_MODEL, replaceData, update, useData, type Data } from "../store";
import { shortDays } from "../dates";
import { Button, Field, inputClass, Section, Row, Sheet } from "../ui";
import { AccountForm } from "./Friends";
import { UnipaSetup } from "./UnipaSetup";
import { UnipaLoginSheet } from "./UnipaLoginSheet";
import { useUnipaLogin } from "../unipaLogin";

export function Settings({ onClose }: { onClose: () => void }) {
  const data = useData();
  const [key, setKey] = useState(data.settings.geminiKey);
  const [showKey, setShowKey] = useState(false);
  const [message, setMessage] = useState("");
  const fileInput = useRef<HTMLInputElement | null>(null);
  const [unipaOpen, setUnipaOpen] = useState(false);
  const [unipaLoginOpen, setUnipaLoginOpen] = useState(false);
  const unipaLogin = useUnipaLogin();
  const settings = data.settings;
  const set = (change: Partial<Data["settings"]>) => update((draft) => void Object.assign(draft.settings, change));

  async function exportBackup() {
    const { account, ...rest } = data;
    void account;
    const blob = new Blob([JSON.stringify(rest, null, 2)], { type: "application/json" });
    const file = new File([blob], `studyos-backup-${new Date().toISOString().slice(0, 10)}.json`, { type: "application/json" });
    try {
      // iPhone: opens the share sheet (save to Files, AirDrop, send to yourself).
      if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file], title: "StudyOS backup" });
    } catch {
      return;
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = file.name;
    link.click();
  }

  async function importBackup(file: File | undefined) {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as Partial<Data>;
      if (!Array.isArray(parsed.courses) || !Array.isArray(parsed.tasks)) throw new Error("bad");
      if (!confirm("Replace the courses, classes, and deadlines on this phone with this backup?")) return;
      replaceData({ ...data, ...parsed, account: data.account, settings: { ...data.settings, ...parsed.settings, geminiKey: parsed.settings?.geminiKey || data.settings.geminiKey } } as Data);
      setMessage("Backup restored.");
    } catch {
      setMessage("That file isn't a StudyOS backup.");
    }
  }

  return <Sheet title="Settings" onClose={onClose}>
    <Field label="Your name"><input value={settings.name} onChange={(event) => set({ name: event.target.value })} placeholder="Moksh" className={inputClass} /></Field>

    <div className="rounded-2xl bg-surface p-4">
      <p className="font-semibold">AI assistant</p>
      <p className="mt-1 text-sm text-muted">{data.settings.geminiKey ? "Using your own Gemini key." : data.account ? "On. It's built in and free, no key needed." : "Create your free account (on the Assistant tab) to turn it on. No key needed."}</p>
      <details className="mt-3">
        <summary className="cursor-pointer text-sm font-medium text-accent">Advanced: use my own Gemini key</summary>
        <div className="mt-3 space-y-3">
          <p className="text-sm text-muted">Optional. Only if you hit the daily limit. Get a key at <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-medium text-accent">Google AI Studio <ExternalLink className="h-3 w-3" /></a>.</p>
          <div className="flex gap-2">
            <input type={showKey ? "text" : "password"} value={key} onChange={(event) => setKey(event.target.value.trim())} placeholder="Paste a Gemini API key" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={inputClass} />
            <Button kind="soft" onClick={() => setShowKey(!showKey)}>{showKey ? "Hide" : "Show"}</Button>
          </div>
          <Button className="w-full" onClick={() => { set({ geminiKey: key }); setMessage(key ? "Your own key is saved on this phone." : "Using StudyOS's built-in AI again."); }}>{key ? "Save key" : "Use built-in AI"}</Button>
          <Field label="AI model (own key only)"><input value={settings.model} onChange={(event) => set({ model: event.target.value.trim() || DEFAULT_MODEL })} autoCapitalize="none" autoCorrect="off" className={inputClass} /></Field>
        </div>
      </details>
    </div>

    <Field label="My class times" hint="Used when you say things like “1st period” or import UNIPA.">
      <select value={settings.periodProfile} onChange={(event) => set({ periodProfile: event.target.value as "ygu" | "icla" })} className={inputClass}>
        <option value="ygu">YGU standard (Period 1 = 08:30–10:15)</option>
        <option value="icla">iCLA (Period 1 = 09:00–10:15)</option>
      </select>
    </Field>

    <div className="space-y-3 rounded-2xl bg-surface p-4">
      <p className="font-semibold">Study time (for planning)</p>
      <div className="flex flex-wrap gap-1.5">{[1, 2, 3, 4, 5, 6, 0].map((day) => {
        const on = settings.studyDays.includes(day);
        return <button key={day} type="button" onClick={() => set({ studyDays: on ? settings.studyDays.filter((d) => d !== day) : [...settings.studyDays, day] })} className={`rounded-full px-3 py-1.5 text-sm font-medium ${on ? "bg-accent text-white dark:text-[#05070f]" : "bg-surface-2 text-muted"}`}>{shortDays[day]}</button>;
      })}</div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="From"><select value={settings.studyStart} onChange={(event) => set({ studyStart: Number(event.target.value) })} className={inputClass}>{Array.from({ length: 18 }, (_, i) => i + 5).map((hour) => <option key={hour} value={hour}>{hour}:00</option>)}</select></Field>
        <Field label="Until"><select value={settings.studyEnd} onChange={(event) => set({ studyEnd: Number(event.target.value) })} className={inputClass}>{Array.from({ length: 18 }, (_, i) => i + 7).map((hour) => <option key={hour} value={hour}>{hour}:00</option>)}</select></Field>
      </div>
    </div>

    {data.account && <ProfilePhoto />}

    <div className="flex items-center justify-between gap-3 rounded-2xl bg-surface p-4">
      <span>
        <span className="block font-semibold">Professor mode</span>
        <span className="block text-sm text-muted">Adds a Teach tab: classes, swipe attendance, and notes for students.</span>
      </span>
      <button type="button" role="switch" aria-checked={settings.professorMode} aria-label="Professor mode" onClick={() => set({ professorMode: !settings.professorMode })} className={`relative h-8 w-14 shrink-0 rounded-full transition ${settings.professorMode ? "bg-ok" : "bg-surface-2"}`}>
        <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${settings.professorMode ? "left-7" : "left-1"}`} />
      </button>
    </div>

    <Section title="UNIPA">
      <Row onClick={() => setUnipaLoginOpen(true)}><GraduationCap className="h-5 w-5 text-accent" /><span className="flex-1">StudyOS signs in for you</span><span className="text-sm text-muted">{unipaLogin ? "On" : "Set up"}</span></Row>
      <Row onClick={() => setUnipaOpen(true)}><GraduationCap className="h-5 w-5 text-accent" /><span className="flex-1">UNIPA one-tap button</span><span className="text-sm text-muted">Set up</span></Row>
    </Section>

    <Section title="Your data">
      <Row onClick={() => void exportBackup()}><Download className="h-5 w-5 text-accent" /><span className="flex-1">Back up (save to Files)</span></Row>
      <Row onClick={() => fileInput.current?.click()}><Upload className="h-5 w-5 text-accent" /><span className="flex-1">Restore from backup</span></Row>
    </Section>
    <input ref={fileInput} type="file" accept="application/json,.json" className="hidden" onChange={(event) => { void importBackup(event.target.files?.[0]); event.target.value = ""; }} />
    <p className="px-1 text-xs text-muted">Your courses and deadlines live only on this phone. Back up now and then. If you delete the app or clear Safari data, the backup is how you get them back.</p>

    {data.account && <Section title="Chat account">
      <Row><span className="flex-1">Signed in as <b>@{data.account.username}</b></span></Row>
      <Row onClick={() => void signOut()}><LogOut className="h-5 w-5 text-danger" /><span className="flex-1 text-danger">Sign out of chat</span></Row>
    </Section>}

    {message && <p role="status" className="rounded-xl bg-accent-soft px-3 py-2 text-sm">{message}</p>}
    {unipaOpen && <UnipaSetup onClose={() => setUnipaOpen(false)} />}
    {unipaLoginOpen && <UnipaLoginSheet onClose={() => setUnipaLoginOpen(false)} />}
  </Sheet>;
}

export function Welcome({ onDone }: { onDone: () => void }) {
  const data = useData();
  const [name, setName] = useState(data.settings.name);
  const [step, setStep] = useState<"intro" | "account">("intro");
  const finish = useCallback(() => {
    update((draft) => void (draft.onboarded = true));
    onDone();
  }, [onDone]);
  // Creating or signing in to the account finishes onboarding.
  useEffect(() => {
    if (step === "account" && data.account) finish();
  }, [step, data.account, finish]);
  if (step === "account") {
    return <div className="safe-top safe-bottom mx-auto flex min-h-full max-w-md flex-col justify-center px-5 py-10">
      <AccountForm />
      <button type="button" onClick={finish} className="mt-4 text-center text-sm font-medium text-muted">Skip for now</button>
    </div>;
  }
  return <div className="safe-top safe-bottom mx-auto flex min-h-full max-w-md flex-col justify-center px-6 py-10">
    <img src="/apple-touch-icon.png" alt="" className="h-16 w-16 rounded-2xl shadow-lg" />
    <h1 className="mt-6 text-3xl font-bold tracking-tight">Welcome to StudyOS</h1>
    <p className="mt-2 text-muted">Your classes, deadlines, an AI study assistant, study rooms with music, and chat with friends. Free.</p>
    <ul className="mt-6 space-y-3 text-[15px]">
      <li>📅 <b>Your schedule stays on your phone.</b></li>
      <li>✨ <b>Just tell the assistant</b> what to do: plan your week, add homework, or import UNIPA.</li>
      <li>🎧 <b>Study rooms:</b> study with friends, a shared timer, and a music queue.</li>
    </ul>
    <label className="mt-8 block">
      <span className="mb-1 block px-1 text-[13px] font-medium text-muted">What should we call you?</span>
      <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Your first name" className={inputClass} />
    </label>
    <Button className="mt-4 w-full py-3.5" onClick={() => { update((draft) => void (draft.settings.name = name.trim())); setStep("account"); }}>Continue</Button>
  </div>;
}

/** Students' profile photo, shown on their professor's attendance cards. */
function ProfilePhoto() {
  const [photo, setPhoto] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    api<{ photo: string | null }>("photo").then((result) => setPhoto(result.photo)).catch(() => setPhoto(null));
  }, []);
  const upload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await photoToDataUrl(file);
      await api("photo", { method: "PUT", body: { photo: dataUrl } });
      setPhoto(dataUrl);
      setError("");
    } catch (failure) {
      setError((failure as Error).message);
    }
  };
  return <div className="flex items-center gap-4 rounded-2xl bg-surface p-4">
    <button type="button" onClick={() => input.current?.click()} aria-label="Change profile photo" className="shrink-0">
      {photo ? <img src={photo} alt="" className="h-16 w-16 rounded-full object-cover" /> : <span className="flex h-16 w-16 items-center justify-center rounded-full bg-accent-soft text-accent"><Camera className="h-6 w-6" /></span>}
    </button>
    <span className="min-w-0 flex-1">
      <span className="block font-semibold">Profile photo</span>
      <span className="block text-sm text-muted">Optional. Your professors see it when taking attendance.</span>
      {error && <span role="alert" className="block text-sm text-danger">{error}</span>}
      <span className="mt-1 flex gap-3 text-sm font-medium">
        <button type="button" onClick={() => input.current?.click()} className="text-accent">{photo ? "Change" : "Add photo"}</button>
        {photo && <button type="button" onClick={() => void api("photo", { method: "PUT", body: { photo: null } }).then(() => setPhoto(null))} className="text-muted">Remove</button>}
      </span>
    </span>
    <input ref={input} type="file" accept="image/*" className="hidden" onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ""; }} />
  </div>;
}
