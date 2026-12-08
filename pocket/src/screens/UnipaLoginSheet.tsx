import { useState } from "react";
import { Loader2, LockKeyhole } from "lucide-react";

import { getUnipaLogin, setUnipaLogin, syncUnipa, useUnipaLogin } from "../unipaLogin";
import { useData } from "../store";
import { Button, Field, inputClass, Sheet } from "../ui";

/** Save the UNIPA login once; StudyOS's server then signs in and reads UNIPA whenever you sync. */
export function UnipaLoginSheet({ onClose, onSynced }: { onClose: () => void; onSynced?: (text: string) => void }) {
  const data = useData();
  const saved = useUnipaLogin();
  const [url, setUrl] = useState(saved?.url ?? "");
  const [userId, setUserId] = useState(saved?.userId ?? "");
  const [password, setPassword] = useState(saved?.password ?? "");
  const [agreed, setAgreed] = useState(Boolean(saved));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const save = async () => {
    setBusy(true);
    setMessage("");
    const login = { url: url.trim(), userId: userId.trim(), password, lastSync: getUnipaLogin()?.lastSync };
    try {
      const result = await syncUnipa(login);
      setUnipaLogin({ ...login, lastSync: new Date().toISOString() });
      setMessage(`Signed in. Read ${result.pages} UNIPA page${result.pages === 1 ? "" : "s"}${result.files ? ` and found ${result.files} file${result.files === 1 ? "" : "s"}` : ""}.`);
      if (onSynced) {
        onSynced(result.text);
        onClose();
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Couldn't sign in.");
    }
    setBusy(false);
  };

  return <Sheet title="StudyOS signs in to UNIPA" onClose={onClose}>
    <p className="text-sm text-muted">Save your UNIPA login once. Then <b>Assistant → Sync UNIPA</b> (or just asking "check UNIPA") signs in for you and brings in your timetable, assignments, notices, and attendance. No bookmark needed.</p>

    {!data.account && <p className="rounded-xl bg-accent-soft px-3 py-2 text-sm">Make your free StudyOS account first (Assistant or Friends tab).</p>}

    <Field label="UNIPA address" hint="Open UNIPA in Safari and copy the address of the page where you type your ID and password.">
      <input className={inputClass} value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://unipa.….ac.jp/uprx/" inputMode="url" autoCapitalize="none" autoCorrect="off" />
    </Field>
    <Field label="UNIPA ID"><input className={inputClass} value={userId} onChange={(event) => setUserId(event.target.value)} autoComplete="username" autoCapitalize="none" autoCorrect="off" /></Field>
    <Field label="UNIPA password"><input className={inputClass} type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" /></Field>

    <label className="flex items-start gap-2 rounded-2xl bg-surface p-3 text-sm">
      <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} className="mt-1 h-4 w-4 accent-[var(--accent)]" />
      <span><LockKeyhole className="mr-1 inline h-3.5 w-3.5" />I understand: my login is saved <b>on this phone only</b> (not in backups) and sent to StudyOS's server only while it signs in. It is never stored there. StudyOS only reads UNIPA and never submits anything except the sign-in. My school may not allow other apps to sign in for me.</span>
    </label>

    {message && <p role="status" className="rounded-xl bg-surface px-3 py-2 text-sm">{message}</p>}

    <Button onClick={() => void save()} disabled={busy || !agreed || !url.trim() || !userId.trim() || !password || !data.account}>{busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Signing in…</> : saved ? "Save and sync now" : "Save and sign in"}</Button>
    {saved && <Button kind="plain" onClick={() => { setUnipaLogin(null); setPassword(""); setMessage("UNIPA login removed from this phone."); }}>Forget my UNIPA login</Button>}
    <p className="text-xs text-muted">If your UNIPA uses a Microsoft sign-in or a 2-step code, this can't work. Use the Send to StudyOS button instead.</p>
  </Sheet>;
}
