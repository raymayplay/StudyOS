"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowUp, Loader2 } from "lucide-react";

import { Avatar, notifySocialChanged, socialApi, timeLabel, type ChatMessage, type SocialUser } from "@/components/social/api";

/** One-to-one chat. New messages arrive by polling every few seconds. */
export function ChatThread({ myId, friend }: { myId: string; friend: SocialUser }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [readUpTo, setReadUpTo] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const lastId = useRef(0);
  const bottom = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLTextAreaElement | null>(null);

  const merge = useCallback((incoming: ChatMessage[]) => {
    if (!incoming.length) return;
    setMessages((current) => {
      const known = new Set(current.map((message) => message.id));
      const next = [...current, ...incoming.filter((message) => !known.has(message.id))].sort((left, right) => left.id - right.id);
      lastId.current = next.at(-1)?.id ?? 0;
      return next;
    });
  }, []);

  const fetchNew = useCallback(async () => {
    try {
      const data = await socialApi<{ messages: ChatMessage[]; readUpTo: number }>(`chats/${friend.id}${lastId.current ? `?after=${lastId.current}` : ""}`);
      merge(data.messages);
      setReadUpTo(data.readUpTo ?? 0);
      setError("");
      if (data.messages.some((message) => message.senderId !== myId)) notifySocialChanged();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setLoaded(true);
    }
  }, [friend.id, merge, myId]);

  useEffect(() => {
    const first = window.setTimeout(fetchNew, 0);
    const timer = window.setInterval(fetchNew, 3_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [fetchNew]);

  useLayoutEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  async function send() {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const data = await socialApi<{ message: ChatMessage }>(`chats/${friend.id}`, { method: "POST", body: { body } });
      setDraft("");
      merge([data.message]);
      input.current?.focus();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSending(false);
    }
  }

  const latestMine = [...messages].reverse().find((message) => message.senderId === myId);

  return <div className="mx-auto flex max-w-2xl flex-col">
    <header className="sticky top-0 z-10 -mx-4 flex items-center gap-3 border-b border-white/10 bg-[#070a17]/90 px-4 py-3 backdrop-blur-xl sm:mx-0 sm:rounded-2xl sm:border">
      <Link href="/chats" aria-label="Back to chats" className="-ml-1 rounded-full p-1.5 text-slate-300 hover:bg-white/5"><ArrowLeft className="h-5 w-5" /></Link>
      <Avatar user={friend} size={38} />
      <div className="min-w-0">
        <p className="truncate font-semibold text-white">{friend.displayName}</p>
        <p className="truncate text-xs text-slate-400">@{friend.username}</p>
      </div>
    </header>

    {error && <p role="alert" className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">{error}</p>}

    <div className="chat-messages flex-1 space-y-1 py-4" aria-live="polite">
      {!loaded && <p className="text-center text-sm text-slate-400">Loading…</p>}
      {loaded && messages.length === 0 && <div className="py-16 text-center">
        <p className="text-4xl">👋</p>
        <p className="mt-3 font-medium text-white">Start the conversation</p>
        <p className="mt-1 text-sm text-slate-400">Say hi to {friend.displayName}, or plan a study session together.</p>
      </div>}
      {messages.map((message, index) => {
        const mine = message.senderId === myId;
        const previous = messages[index - 1];
        const showTime = !previous || new Date(message.createdAt).getTime() - new Date(previous.createdAt).getTime() > 10 * 60_000;
        return <div key={message.id}>
          {showTime && <p className="pb-1 pt-3 text-center text-xs text-slate-500">{timeLabel(message.createdAt)}</p>}
          <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
            <p className={`max-w-[80%] whitespace-pre-wrap break-words px-4 py-2.5 text-[15px] leading-6 ${mine ? "rounded-[20px] rounded-br-md bg-violet-500 text-white" : "rounded-[20px] rounded-bl-md bg-slate-800/80 text-slate-100"}`}>{message.body}</p>
          </div>
          {mine && message.id === latestMine?.id && (message.read || message.id <= readUpTo) && <p className="pr-1 pt-0.5 text-right text-[11px] text-slate-500">Read</p>}
        </div>;
      })}
      <div ref={bottom} />
    </div>

    <form onSubmit={(event) => { event.preventDefault(); void send(); }} className="chat-composer z-30 -mx-4 flex items-end gap-2 border-t border-white/10 bg-[#070a17]/95 px-3 py-2.5 backdrop-blur-xl sm:mx-0 sm:rounded-2xl sm:border">
      <textarea
        ref={input}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) { event.preventDefault(); void send(); } }}
        rows={1}
        maxLength={4000}
        enterKeyHint="send"
        placeholder="Message"
        aria-label={`Message ${friend.displayName}`}
        className="max-h-36 min-h-[44px] flex-1 resize-none rounded-3xl border border-white/10 bg-slate-950/60 px-4 py-2.5 text-base text-white placeholder:text-slate-500"
      />
      <button type="submit" disabled={sending || !draft.trim()} aria-label="Send" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-violet-500 text-white hover:bg-violet-400 disabled:opacity-40">
        {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <ArrowUp className="h-5 w-5" />}
      </button>
    </form>
  </div>;
}
