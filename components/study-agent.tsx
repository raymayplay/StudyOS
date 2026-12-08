"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Bot, Check, CircleAlert, Loader2, Mic, MicOff, Paperclip, Plus, Send, ShieldAlert, Sparkles, X } from "lucide-react";

import { extractUnipaPageForAgent } from "@/lib/unipa";

type ToolStatus = "running" | "done" | "error" | "pending";
type Item =
  | { kind: "user"; text: string; attachments: string[] }
  | { kind: "assistant"; text: string }
  | { kind: "tool"; callId: string; label: string; status: ToolStatus; detail?: string }
  | { kind: "error"; text: string };
type Approval = { id: string; name: string; description: string };
type Attachment = { name: string; text: string };

type AgentEvent =
  | { type: "conversation"; id: string }
  | { type: "assistant"; text: string }
  | { type: "tool"; callId: string; name: string; label: string; status: "running" | "done" | "error"; detail?: string }
  | { type: "approval"; calls: Approval[] }
  | { type: "done"; changed: boolean }
  | { type: "error"; message: string };

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
};
type RecognitionConstructor = new () => Recognition;

const STORAGE_KEY = "studyos-agent-conversation";
const MAX_ATTACHMENT_CHARS = 120_000;

export const OPEN_AGENT_EVENT = "studyos:open-agent";

function readStoredId() {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function storeId(id: string | null) {
  try {
    if (id) localStorage.setItem(STORAGE_KEY, id);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage can be unavailable (private mode); the conversation still works for this page view.
  }
}

/** Minimal, safe rendering: paragraphs, bullet lines, **bold**, and clickable URLs. */
function RichText({ text }: { text: string }) {
  const renderInline = (line: string, key: string) => line.split(/(\*\*[^*]+\*\*|https?:\/\/[^\s)]+)/g).filter(Boolean).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={`${key}-${index}`} className="font-semibold text-white">{part.slice(2, -2)}</strong>;
    if (/^https?:\/\//.test(part)) return <a key={`${key}-${index}`} href={part} target="_blank" rel="noreferrer" className="break-all text-violet-300 underline">{part}</a>;
    return <span key={`${key}-${index}`}>{part}</span>;
  });
  return <div className="space-y-1.5">
    {text.split(/\n/).map((line, index) => {
      const bullet = /^\s*(?:[-*•]|\d+\.)\s+(.*)$/.exec(line);
      const heading = /^\s*#{1,4}\s+(.*)$/.exec(line);
      if (!line.trim()) return <div key={index} className="h-1" />;
      if (heading) return <p key={index} className="pt-1 font-semibold text-white">{renderInline(heading[1], String(index))}</p>;
      if (bullet) return <p key={index} className="flex gap-2"><span className="text-violet-300">•</span><span>{renderInline(bullet[1], String(index))}</span></p>;
      return <p key={index}>{renderInline(line, String(index))}</p>;
    })}
  </div>;
}

export function StudyAgent() {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [approvalChoice, setApprovalChoice] = useState<Record<string, boolean>>({});
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [listening, setListening] = useState(false);
  const recognition = useRef<Recognition | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const loadedRef = useRef(false);

  const applyApprovals = useCallback((calls: Approval[]) => {
    setApprovals(calls);
    setApprovalChoice(Object.fromEntries(calls.map((call) => [call.id, true])));
  }, []);

  // Restore the last conversation the first time the panel opens.
  useEffect(() => {
    if (!open || loadedRef.current) return;
    loadedRef.current = true;
    const storedId = readStoredId();
    if (!storedId) return;
    void fetch(`/api/agent?id=${encodeURIComponent(storedId)}`).then(async (response) => {
      if (!response.ok) {
        storeId(null);
        return;
      }
      const data = await response.json() as { id: string; items: Item[]; pending: Approval[] };
      setConversationId(data.id);
      setItems(data.items);
      applyApprovals(data.pending);
    }).catch(() => undefined);
  }, [open, applyApprovals]);

  useEffect(() => {
    const handler = (event: Event) => {
      const prompt = (event as CustomEvent<{ prompt?: string }>).detail?.prompt;
      setOpen(true);
      if (prompt) setInput(prompt);
      requestAnimationFrame(() => inputRef.current?.focus());
    };
    window.addEventListener(OPEN_AGENT_EVENT, handler);
    return () => window.removeEventListener(OPEN_AGENT_EVENT, handler);
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [items, approvals, busy]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const handleEvent = useCallback((event: AgentEvent) => {
    switch (event.type) {
      case "conversation":
        setConversationId(event.id);
        storeId(event.id);
        break;
      case "assistant":
        setItems((current) => [...current, { kind: "assistant", text: event.text }]);
        break;
      case "tool":
        setItems((current) => {
          const index = current.findIndex((item) => item.kind === "tool" && item.callId === event.callId);
          const next: Item = { kind: "tool", callId: event.callId, label: event.label, status: event.status, detail: event.detail };
          if (index < 0) return [...current, next];
          const copy = [...current];
          copy[index] = next;
          return copy;
        });
        break;
      case "approval":
        setItems((current) => [...current, ...event.calls.map((call): Item => ({ kind: "tool", callId: call.id, label: call.description, status: "pending" }))]);
        applyApprovals(event.calls);
        break;
      case "done":
        if (event.changed) router.refresh();
        break;
      case "error":
        setItems((current) => [...current, { kind: "error", text: event.message }]);
        break;
    }
  }, [applyApprovals, router]);

  async function stream(body: Record<string, unknown>) {
    setBusy(true);
    setNotice("");
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const response = await fetch("/api/agent", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: controller.signal });
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({})) as { error?: string };
        setItems((current) => [...current, { kind: "error", text: data.error || "The agent is unavailable right now." }]);
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        let boundary = buffer.indexOf("\n\n");
        while (boundary >= 0) {
          const chunk = buffer.slice(0, boundary).trim();
          buffer = buffer.slice(boundary + 2);
          if (chunk.startsWith("data:")) {
            try {
              handleEvent(JSON.parse(chunk.slice(5)) as AgentEvent);
            } catch {
              // Ignore a malformed event and keep reading.
            }
          }
          boundary = buffer.indexOf("\n\n");
        }
        if (done) break;
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setItems((current) => [...current, { kind: "error", text: "The connection to StudyOS was interrupted." }]);
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
      // Mark any tool still spinning as interrupted.
      setItems((current) => current.map((item) => item.kind === "tool" && item.status === "running" ? { ...item, status: "error", detail: "Interrupted" } : item));
    }
  }

  async function send() {
    const message = input.trim();
    if (!message || busy) return;
    setItems((current) => [
      ...current.map((item) => item.kind === "tool" && item.status === "pending" ? { ...item, status: "error" as const, detail: "Skipped" } : item),
      { kind: "user", text: message, attachments: attachments.map((attachment) => attachment.name) },
    ]);
    setApprovals([]);
    setInput("");
    const outgoing = attachments;
    setAttachments([]);
    await stream({ ...(conversationId ? { conversationId } : {}), message, attachments: outgoing });
  }

  async function resolveApprovals(approveSelected: boolean) {
    if (!conversationId || busy) return;
    const decisions = Object.fromEntries(approvals.map((call) => [call.id, approveSelected && approvalChoice[call.id] !== false]));
    setItems((current) => current.filter((item) => !(item.kind === "tool" && item.status === "pending")));
    setApprovals([]);
    await stream({ conversationId, approvals: decisions });
  }

  function newConversation() {
    abortRef.current?.abort();
    setConversationId(null);
    storeId(null);
    setItems([]);
    setApprovals([]);
    setAttachments([]);
    setNotice("");
    inputRef.current?.focus();
  }

  async function addFiles(files: FileList | null) {
    if (!files) return;
    const next: Attachment[] = [];
    for (const file of Array.from(files).slice(0, 3 - attachments.length)) {
      if (file.size > 5 * 1024 * 1024) {
        setNotice(`${file.name} is larger than 5 MB. Save the UNIPA page as "HTML only" or paste the table instead.`);
        continue;
      }
      try {
        const raw = await file.text();
        const isHtml = /\.html?$/i.test(file.name) || file.type === "text/html" || /^\s*<(?:!doctype|html)/i.test(raw);
        const text = (isHtml ? extractUnipaPageForAgent(raw) : raw).slice(0, MAX_ATTACHMENT_CHARS);
        if (text.trim()) next.push({ name: file.name, text });
        else setNotice(`${file.name} has no readable text.`);
      } catch {
        setNotice(`Could not read ${file.name}.`);
      }
    }
    if (next.length) setAttachments((current) => [...current, ...next].slice(0, 3));
  }

  function toggleVoice() {
    if (listening) {
      recognition.current?.abort();
      return;
    }
    const speechWindow = window as typeof window & { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
    const SpeechRecognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setNotice("Voice input isn't supported in this browser. Try Chrome, or type instead.");
      return;
    }
    const next = new SpeechRecognition();
    next.lang = navigator.language?.startsWith("ja") ? "ja-JP" : "en-US";
    next.continuous = false;
    next.interimResults = false;
    next.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (transcript) setInput((current) => (current ? `${current} ${transcript}` : transcript));
    };
    next.onerror = (event) => setNotice(`Voice input stopped: ${event.error}.`);
    next.onend = () => setListening(false);
    recognition.current = next;
    setNotice("Listening…");
    setListening(true);
    next.start();
  }

  return <>
    {/* Hidden inside a friend chat so it never covers the message box. */}
    {!open && !pathname.startsWith("/chats/") && <button type="button" onClick={() => { setOpen(true); requestAnimationFrame(() => inputRef.current?.focus()); }} className="agent-launcher fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-violet-500 to-indigo-500 px-4 py-3 text-sm font-semibold text-white shadow-xl shadow-violet-950/40 transition hover:brightness-110" aria-label="Open the StudyOS agent">
      <Sparkles className="h-4 w-4" /> Ask StudyOS
    </button>}

    {open && <section role="dialog" aria-label="StudyOS agent" className="agent-panel fixed inset-0 z-50 flex flex-col border-white/10 sm:inset-auto sm:bottom-4 sm:right-4 sm:top-4 sm:w-[440px] sm:rounded-3xl sm:border">
      <header className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/15 text-violet-200"><Bot className="h-5 w-5" /></div>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-white">StudyOS agent</h2>
          <p className="text-xs text-slate-400">Plans, edits, and imports for you. Just ask.</p>
        </div>
        <button type="button" onClick={newConversation} className="rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-white" aria-label="New conversation" title="New conversation"><Plus className="h-4 w-4" /></button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-white" aria-label="Close agent"><X className="h-4 w-4" /></button>
      </header>

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 text-sm leading-6 text-slate-200" aria-live="polite">
        {items.length === 0 && <div className="rounded-2xl border border-white/10 bg-slate-950/30 p-4 text-slate-300">
          <p className="font-medium text-white">What do you need?</p>
          <p className="mt-2 text-xs leading-5 text-slate-400">Talk to me like a study partner. I can read your PDFs, plan your week around classes, add or move deadlines and classes, and set up your timetable from UNIPA: attach a saved UNIPA page with the paperclip, or paste the table.</p>
        </div>}
        {items.map((item, index) => {
          if (item.kind === "user") return <div key={index} className="ml-8 rounded-2xl rounded-br-md bg-violet-500/20 px-3 py-2 text-white">
            <p className="whitespace-pre-wrap break-words">{item.text}</p>
            {item.attachments.length > 0 && <p className="mt-1 flex flex-wrap gap-1 text-xs text-violet-200">{item.attachments.map((name) => <span key={name} className="inline-flex items-center gap-1"><Paperclip className="h-3 w-3" />{name}</span>)}</p>}
          </div>;
          if (item.kind === "assistant") return <div key={index} className="mr-4 break-words rounded-2xl rounded-bl-md border border-white/10 bg-slate-950/30 px-3 py-2"><RichText text={item.text} /></div>;
          if (item.kind === "error") return <p key={index} role="alert" className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100"><CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />{item.text}</p>;
          return <div key={item.callId + index} className="flex items-center gap-2 text-xs text-slate-400">
            {item.status === "running" && <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-300" />}
            {item.status === "done" && <Check className="h-3.5 w-3.5 text-emerald-300" />}
            {item.status === "error" && <CircleAlert className="h-3.5 w-3.5 text-amber-300" />}
            {item.status === "pending" && <ShieldAlert className="h-3.5 w-3.5 text-amber-300" />}
            <span className="min-w-0 truncate">{item.label}{item.detail ? ` · ${item.detail}` : ""}</span>
          </div>;
        })}
        {busy && !items.some((item) => item.kind === "tool" && item.status === "running") && <p className="flex items-center gap-2 text-xs text-slate-400"><Loader2 className="h-3.5 w-3.5 animate-spin text-violet-300" /> Thinking…</p>}
        {approvals.length > 0 && !busy && <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-3">
          <p className="flex items-center gap-2 text-sm font-semibold text-white"><ShieldAlert className="h-4 w-4 text-amber-300" /> Approve before I continue</p>
          <ul className="mt-2 space-y-2">
            {approvals.map((call) => <li key={call.id}><label className="flex cursor-pointer items-start gap-2 text-xs text-slate-200">
              {approvals.length > 1 && <input type="checkbox" checked={approvalChoice[call.id] !== false} onChange={(event) => setApprovalChoice((current) => ({ ...current, [call.id]: event.target.checked }))} className="mt-0.5 h-4 w-4 accent-amber-500" />}
              <span>{call.description}</span>
            </label></li>)}
          </ul>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => void resolveApprovals(true)} className="rounded-xl bg-amber-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400">{approvals.length > 1 ? "Approve selected" : "Approve"}</button>
            <button type="button" onClick={() => void resolveApprovals(false)} className="rounded-xl border border-white/15 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/5">Decline</button>
          </div>
        </div>}
      </div>

      <form onSubmit={(event) => { event.preventDefault(); void send(); }} className="border-t border-white/10 p-3">
        {attachments.length > 0 && <div className="mb-2 flex flex-wrap gap-2">{attachments.map((attachment, index) => <span key={`${attachment.name}-${index}`} className="inline-flex max-w-full items-center gap-1 rounded-lg border border-white/10 bg-slate-950/40 px-2 py-1 text-xs text-slate-200">
          <Paperclip className="h-3 w-3 shrink-0" /><span className="truncate">{attachment.name}</span>
          <button type="button" onClick={() => setAttachments((current) => current.filter((_, position) => position !== index))} aria-label={`Remove ${attachment.name}`} className="text-slate-400 hover:text-white"><X className="h-3 w-3" /></button>
        </span>)}</div>}
        {notice && <p role="status" className="mb-2 text-xs text-sky-200">{notice}</p>}
        <div className="flex items-end gap-2">
          <label className="cursor-pointer rounded-xl border border-white/10 p-2.5 text-slate-300 hover:bg-white/5" title="Attach a saved UNIPA page or text file">
            <Paperclip className="h-4 w-4" /><span className="sr-only">Attach a file</span>
            <input type="file" multiple accept=".html,.htm,.txt,.csv,.tsv,.md,text/html,text/plain,text/csv" className="sr-only" onChange={(event) => { void addFiles(event.target.files); event.target.value = ""; }} />
          </label>
          <button type="button" onClick={toggleVoice} className="rounded-xl border border-white/10 p-2.5 text-slate-300 hover:bg-white/5" aria-label={listening ? "Stop voice input" : "Voice input"}>{listening ? <MicOff className="h-4 w-4 text-rose-300" /> : <Mic className="h-4 w-4" />}</button>
          <textarea ref={inputRef} value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} rows={1} maxLength={4000} placeholder="Ask anything…" aria-label="Message the StudyOS agent" className="max-h-40 min-h-[42px] flex-1 resize-none rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white placeholder:text-slate-500" />
          <button type="submit" disabled={busy || !input.trim()} className="rounded-xl bg-violet-500 p-2.5 text-white hover:bg-violet-400 disabled:opacity-50" aria-label="Send">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}</button>
        </div>
      </form>
    </section>}
  </>;
}
