import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUp, Loader2, MessagesSquare, UserPlus, Users } from "lucide-react";

import { api, type ChatSummary, type Message, type User } from "../social";
import { useData } from "../store";
import { chatTime } from "../dates";
import { Avatar, Badge, Button, Empty, Row, Screen, Section } from "../ui";

export function Chats({ onOpen, onFindFriends, friendRequests }: { onOpen: (friend: User) => void; onFindFriends: () => void; friendRequests: number }) {
  const myId = useData().account!.id;
  const [chats, setChats] = useState<ChatSummary[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setChats((await api<{ chats: ChatSummary[] }>("chats")).chats);
      setError("");
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, []);

  useEffect(() => {
    const first = window.setTimeout(load, 0);
    const timer = window.setInterval(load, 6_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [load]);

  return <Screen title="Chats" action={<button type="button" onClick={onFindFriends} className="relative mb-1 flex items-center gap-1.5 rounded-full bg-surface px-3 py-2 text-sm font-medium text-accent"><Users className="h-4 w-4" /> Friends{friendRequests > 0 && <span className="absolute -right-1 -top-1"><Badge count={friendRequests} /></span>}</button>}>
    {error && <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
    {chats === null && !error && <p className="px-2 text-sm text-muted">Loading…</p>}
    {chats?.length === 0 && <div className="rounded-2xl bg-surface"><Empty icon={<MessagesSquare className="h-6 w-6" />} title="No chats yet" text="Add a friend by username and you can message them here." action={<Button onClick={onFindFriends}><UserPlus className="h-4 w-4" /> Add friends</Button>} /></div>}
    {chats && chats.length > 0 && <Section>
      {chats.map((chat) => <Row key={chat.friend.id} onClick={() => onOpen(chat.friend)}>
        <Avatar name={chat.friend.displayName} seed={chat.friend.username} size={48} />
        <span className="min-w-0 flex-1">
          <span className={`block truncate ${chat.unread ? "font-semibold" : "font-medium"}`}>{chat.friend.displayName}</span>
          <span className={`block truncate text-sm ${chat.unread ? "" : "text-muted"}`}>{chat.lastMessage ? `${chat.lastMessage.senderId === myId ? "You: " : ""}${chat.lastMessage.body}` : "Say hi 👋"}</span>
        </span>
        <span className="flex flex-col items-end gap-1">
          {chat.lastMessage && <span className="text-xs text-muted">{chatTime(chat.lastMessage.createdAt).replace(/^Yesterday .*/, "Yesterday")}</span>}
          <Badge count={chat.unread} />
        </span>
      </Row>)}
    </Section>}
  </Screen>;
}

/** One-to-one chat; new messages arrive by checking every few seconds. */
export function ChatThread({ friend, onBack, onRead }: { friend: User; onBack: () => void; onRead: () => void }) {
  const myId = useData().account!.id;
  const [messages, setMessages] = useState<Message[]>([]);
  const [readUpTo, setReadUpTo] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const lastId = useRef("");
  const bottom = useRef<HTMLDivElement | null>(null);

  const merge = useCallback((incoming: Message[]) => {
    if (!incoming.length) return;
    setMessages((current) => {
      const known = new Set(current.map((message) => message.id));
      const next = [...current, ...incoming.filter((message) => !known.has(message.id))].sort((a, b) => a.id.localeCompare(b.id));
      lastId.current = next.at(-1)?.id ?? "";
      return next;
    });
  }, []);

  const poll = useCallback(async () => {
    try {
      const data = await api<{ messages: Message[]; readUpTo: string }>(`chats/${friend.id}${lastId.current ? `?after=${encodeURIComponent(lastId.current)}` : ""}`);
      merge(data.messages);
      setReadUpTo(data.readUpTo);
      setError("");
      if (data.messages.some((message) => message.senderId !== myId)) onRead();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setLoaded(true);
    }
  }, [friend.id, merge, myId, onRead]);

  useEffect(() => {
    const first = window.setTimeout(poll, 0);
    const timer = window.setInterval(poll, 3_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [poll]);

  useLayoutEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  async function send() {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const data = await api<{ message: Message }>(`chats/${friend.id}`, { method: "POST", body: { body } });
      setDraft("");
      merge([data.message]);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSending(false);
    }
  }

  const latestMine = [...messages].reverse().find((message) => message.senderId === myId);

  return <div className="mx-auto flex h-full max-w-xl flex-col">
    <header className="safe-top flex items-center gap-3 border-b border-line bg-bg/90 px-3 pb-2 backdrop-blur-xl">
      <button type="button" onClick={onBack} aria-label="Back" className="mt-2 rounded-full p-1.5 text-accent"><ArrowLeft className="h-6 w-6" /></button>
      <Avatar name={friend.displayName} seed={friend.username} size={36} />
      <div className="mt-2 min-w-0"><p className="truncate font-semibold">{friend.displayName}</p><p className="truncate text-xs text-muted">@{friend.username}</p></div>
    </header>

    <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-3">
      {error && <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
      {!loaded && <p className="text-center text-sm text-muted">Loading…</p>}
      {loaded && messages.length === 0 && <div className="py-16 text-center"><p className="text-4xl">👋</p><p className="mt-3 font-semibold">Start the conversation</p><p className="mt-1 text-sm text-muted">Say hi to {friend.displayName}, or plan a study session together.</p></div>}
      {messages.map((message, index) => {
        const mine = message.senderId === myId;
        const previous = messages[index - 1];
        const showTime = !previous || new Date(message.createdAt).getTime() - new Date(previous.createdAt).getTime() > 10 * 60_000;
        return <div key={message.id}>
          {showTime && <p className="pb-1 pt-3 text-center text-xs text-muted">{chatTime(message.createdAt)}</p>}
          <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
            <p className={`max-w-[80%] whitespace-pre-wrap break-words px-4 py-2 text-[16px] leading-6 ${mine ? "rounded-[20px] rounded-br-md bg-accent text-white dark:text-[#05070f]" : "rounded-[20px] rounded-bl-md bg-bubble"}`}>{message.body}</p>
          </div>
          {mine && message.id === latestMine?.id && readUpTo && message.id <= readUpTo && <p className="pr-1 pt-0.5 text-right text-[11px] text-muted">Read</p>}
        </div>;
      })}
      <div ref={bottom} />
    </div>

    <form onSubmit={(event) => { event.preventDefault(); void send(); }} className="above-tabbar-margin flex items-end gap-2 border-t border-line bg-bg px-3 py-2">
      <textarea value={draft} onChange={(event) => setDraft(event.target.value)} rows={1} maxLength={4000} placeholder="Message" aria-label={`Message ${friend.displayName}`} className="max-h-36 min-h-[44px] flex-1 resize-none rounded-3xl border border-line bg-surface px-4 py-2.5 outline-none focus:border-accent" />
      <button type="submit" disabled={sending || !draft.trim()} aria-label="Send" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-white disabled:opacity-40 dark:text-[#05070f]">{sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <ArrowUp className="h-5 w-5" />}</button>
    </form>
  </div>;
}
