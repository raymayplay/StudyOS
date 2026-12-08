import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUp, Check, CircleAlert, Loader2, Paperclip, ShieldAlert, Sparkles, SquarePen, GraduationCap, ClipboardPaste } from "lucide-react";

import { loadConversation, resolveApprovals, saveConversation, sendMessage, type Conversation } from "../agent";
import { useData } from "../store";
import { Button, Empty } from "../ui";
import { AccountForm } from "./Friends";
import { UnipaSetup } from "./UnipaSetup";
import { isUnipaPayload } from "../unipaButton";
import { syncUnipa, useUnipaLogin } from "../unipaLogin";
import { UnipaLoginSheet } from "./UnipaLoginSheet";

/** Renders **bold**, bullet lines, and links safely (no HTML injection). */
function RichText({ text }: { text: string }) {
  const inline = (line: string): ReactNode[] => line.split(/(\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s)]+)/g).filter(Boolean).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) return <span key={index} className="font-medium">{part.slice(1, -1)}</span>;
    if (/^https?:\/\//.test(part)) return <a key={index} href={part} target="_blank" rel="noreferrer" className="break-all underline">{part}</a>;
    return <span key={index}>{part}</span>;
  });
  return <div className="space-y-1">{text.split("\n").map((line, index) => {
    if (!line.trim()) return <div key={index} className="h-1" />;
    const bullet = /^\s*(?:[-*•]|\d+\.)\s+(.*)$/.exec(line);
    const heading = /^\s*#{1,4}\s+(.*)$/.exec(line);
    if (heading) return <p key={index} className="font-semibold">{inline(heading[1])}</p>;
    if (bullet) return <p key={index} className="flex gap-2"><span>•</span><span>{inline(bullet[1])}</span></p>;
    return <p key={index}>{inline(line)}</p>;
  })}</div>;
}

export function Assistant({ unipaHint = false, onUnipaHintSeen }: { unipaHint?: boolean; onUnipaHintSeen?: () => void }) {
  const data = useData();
  const [conversation, setConversation] = useState<Conversation>(loadConversation);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const abort = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [conversation.items.length, busy]);

  useEffect(() => () => abort.current?.abort(), []);

  async function run(start: (current: Conversation, events: { onChange: (next: Conversation) => void; signal: AbortSignal }) => Promise<Conversation>) {
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    const result = await start(conversation, { onChange: setConversation, signal: controller.signal });
    if (!controller.signal.aborted) setConversation(result);
    setBusy(false);
    setChoices({});
  }

  const send = () => {
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    void run((current, events) => sendMessage(current, text, events));
  };

  const [setupOpen, setSetupOpen] = useState(false);
  const [unipaNote, setUnipaNote] = useState("");
  const unipaLogin = useUnipaLogin();
  const [loginOpen, setLoginOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // StudyOS signs in to UNIPA on the server and hands everything it read to the assistant.
  const syncFromUnipa = async () => {
    if (busy || syncing) return;
    if (!unipaLogin) return setLoginOpen(true);
    setUnipaNote("");
    setSyncing(true);
    try {
      const result = await syncUnipa();
      setSyncing(false);
      void run((current, events) => sendMessage(current, result.text, events));
    } catch (error) {
      setSyncing(false);
      setUnipaNote(error instanceof Error ? error.message : "Couldn't reach UNIPA.");
    }
  };

  // Reads what the "Send to StudyOS" button copied on the UNIPA page.
  const importFromUnipa = async () => {
    if (busy) return;
    setUnipaNote("");
    onUnipaHintSeen?.();
    let text = "";
    try {
      text = await navigator.clipboard.readText();
    } catch {
      setUnipaNote("Allow Paste when your iPhone asks, or long-press the message box and tap Paste.");
      return;
    }
    if (!isUnipaPayload(text)) {
      setUnipaNote("Nothing from UNIPA copied yet. Open UNIPA in Safari, tap your Send to StudyOS bookmark, then Copy for StudyOS.");
      return;
    }
    void run((current, events) => sendMessage(current, text, events));
  };

  const pending = conversation.pending?.calls ?? [];
  const approve = (yes: boolean) => void run((current, events) => resolveApprovals(current, Object.fromEntries(pending.map((call) => [call.id, yes && choices[call.id] !== false])), events));

  const newChat = () => {
    abort.current?.abort();
    const fresh: Conversation = { contents: [], items: [], pending: null, attachments: {} };
    saveConversation(fresh);
    setConversation(fresh);
    setBusy(false);
  };

  const running = conversation.items.some((item) => item.kind === "tool" && item.status === "running");

  return <div className="mx-auto flex h-full max-w-xl flex-col">
    <header className="safe-top flex items-end justify-between bg-bg/85 px-5 pb-2 backdrop-blur-xl">
      <h1 className="pt-4 text-[32px] font-bold tracking-tight">Assistant</h1>
      <button type="button" onClick={newChat} aria-label="New chat" className="mb-1 rounded-full bg-surface p-2 text-muted"><SquarePen className="h-5 w-5" /></button>
    </header>

    <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
      {!data.settings.geminiKey && !data.account && <div className="mt-4"><AccountForm intro="Make a free account (just a username and password) and the assistant is ready. No keys, no setup." /></div>}

      {conversation.items.length === 0 && (data.settings.geminiKey || data.account) && <Empty icon={<Sparkles className="h-6 w-6" />} title="What do you need?" text={'Talk normally, in English or Japanese: "plan my week", "I finished the essay", "DATA100 moved to Thursday 3rd period". For UNIPA, tap Sync UNIPA below: StudyOS signs in for you and brings in your classes and assignments. You can also ask "check UNIPA for new assignments".'} />}

      <div className="space-y-2 pt-2">
        {conversation.items.map((item, index) => {
          if (item.kind === "user") return <div key={index} className="flex justify-end"><div className="max-w-[85%] whitespace-pre-wrap break-words rounded-[20px] rounded-br-md bg-accent px-4 py-2.5 text-[15px] text-white dark:text-[#05070f]">{item.text}{item.attachment && <span className="mt-1 flex items-center gap-1 text-xs opacity-80"><Paperclip className="h-3 w-3" />{item.attachment}</span>}</div></div>;
          if (item.kind === "assistant") return <div key={index} className="flex justify-start"><div className="max-w-[88%] break-words rounded-[20px] rounded-bl-md bg-surface px-4 py-2.5 text-[15px] leading-6"><RichText text={item.text} /></div></div>;
          if (item.kind === "error") return <p key={index} role="alert" className="flex items-start gap-2 rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />{item.text}</p>;
          return <p key={item.id + index} className="flex items-center gap-2 px-2 text-[13px] text-muted">
            {item.status === "running" && <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />}
            {item.status === "done" && <Check className="h-3.5 w-3.5 text-ok" />}
            {item.status === "error" && <CircleAlert className="h-3.5 w-3.5" />}
            {item.status === "pending" && <ShieldAlert className="h-3.5 w-3.5 text-accent" />}
            <span className="truncate">{item.label}{item.detail ? ` · ${item.detail}` : ""}</span>
          </p>;
        })}
        {busy && !running && <p className="flex items-center gap-2 px-2 text-[13px] text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin text-accent" /> Thinking…</p>}
        {pending.length > 0 && !busy && <div className="rounded-2xl border border-accent/30 bg-accent-soft p-4">
          <p className="flex items-center gap-2 font-semibold"><ShieldAlert className="h-5 w-5 text-accent" /> Approve before I continue</p>
          <ul className="mt-2 space-y-2 text-sm">{pending.map((call) => <li key={call.id}><label className="flex items-start gap-2">
            {pending.length > 1 && <input type="checkbox" checked={choices[call.id] !== false} onChange={(event) => setChoices({ ...choices, [call.id]: event.target.checked })} className="mt-1 h-4 w-4 accent-[var(--accent)]" />}
            <span>{call.description}</span>
          </label></li>)}</ul>
          <div className="mt-3 flex gap-2"><Button onClick={() => approve(true)}>{pending.length > 1 ? "Approve selected" : "Approve"}</Button><Button kind="plain" onClick={() => approve(false)}>Decline</Button></div>
        </div>}
        <div ref={bottom} />
      </div>
    </div>

    {(data.settings.geminiKey || data.account) && <div className={`border-t border-line bg-bg px-3 pt-2 ${unipaHint ? "pb-1" : ""}`}>
      {unipaHint && <p className="pb-1.5 text-sm font-medium">Copied from UNIPA? Tap Import to add it.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void syncFromUnipa()} disabled={busy || syncing} className="flex items-center gap-1.5 rounded-full bg-accent px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40 dark:text-[#05070f]">{syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <GraduationCap className="h-4 w-4" />} {syncing ? "Signing in…" : "Sync UNIPA"}</button>
        <button type="button" onClick={() => void importFromUnipa()} disabled={busy} className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold disabled:opacity-40 ${unipaHint ? "bg-accent text-white dark:text-[#05070f]" : "bg-accent-soft text-accent"}`}><ClipboardPaste className="h-4 w-4" /> Import from UNIPA</button>
        <button type="button" onClick={() => setSetupOpen(true)} className="text-sm text-muted underline-offset-2 hover:underline">How?</button>
      </div>
      {unipaNote && <p role="status" className="pt-1.5 text-xs text-muted">{unipaNote}</p>}
    </div>}

    <form onSubmit={(event) => { event.preventDefault(); if (isUnipaPayload(input)) { const text = input; setInput(""); void run((current, events) => sendMessage(current, text, events)); return; } send(); }} className="above-tabbar-margin flex items-end gap-2 bg-bg px-3 py-2">
      <textarea value={input} onChange={(event) => setInput(event.target.value)} rows={1} placeholder={data.settings.geminiKey || data.account ? "Ask anything, or paste UNIPA…" : "Create your account above first"} disabled={!data.settings.geminiKey && !data.account} aria-label="Message the assistant" className="max-h-40 min-h-[44px] flex-1 resize-none rounded-3xl border border-line bg-surface px-4 py-2.5 outline-none focus:border-accent" />
      <button type="submit" disabled={busy || !input.trim()} aria-label="Send" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-white disabled:opacity-40 dark:text-[#05070f]">{busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <ArrowUp className="h-5 w-5" />}</button>
    </form>
    {setupOpen && <UnipaSetup onClose={() => setSetupOpen(false)} />}
    {loginOpen && <UnipaLoginSheet onClose={() => setLoginOpen(false)} onSynced={(text) => void run((current, events) => sendMessage(current, text, events))} />}
  </div>;
}
