"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { MessagesSquare, UserPlus } from "lucide-react";

import { Avatar, socialApi, timeLabel, type ChatSummary } from "@/components/social/api";

export function ChatList({ myId }: { myId: string }) {
  const [chats, setChats] = useState<ChatSummary[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setChats((await socialApi<{ chats: ChatSummary[] }>("chats")).chats);
      setError("");
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, []);

  useEffect(() => {
    const first = window.setTimeout(load, 0);
    const timer = window.setInterval(load, 6_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [load]);

  return <div className="mx-auto max-w-2xl space-y-4">
    <h1 className="text-2xl font-semibold text-white sm:text-3xl">Chats</h1>
    {error && <p role="alert" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">{error}</p>}
    {chats === null && !error && <p className="text-sm text-slate-400">Loading…</p>}
    {chats?.length === 0 && <div className="card rounded-3xl px-6 py-10 text-center">
      <MessagesSquare className="mx-auto h-12 w-12 text-violet-300" />
      <p className="mt-4 text-lg font-medium text-white">No chats yet</p>
      <p className="mt-1 text-sm text-slate-400">Add a friend by their username and you can message them here.</p>
      <Link href="/friends" className="mt-5 inline-flex items-center gap-2 rounded-full bg-violet-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-violet-400"><UserPlus className="h-4 w-4" /> Add friends</Link>
    </div>}
    {chats && chats.length > 0 && <div className="card divide-y divide-white/5 overflow-hidden rounded-3xl">
      {chats.map((chat) => <Link key={chat.friend.id} href={`/chats/${chat.friend.id}`} className="flex items-center gap-3 px-4 py-3.5 hover:bg-white/[0.03]">
        <Avatar user={chat.friend} size={48} />
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-white ${chat.unread ? "font-semibold" : "font-medium"}`}>{chat.friend.displayName}</span>
          <span className={`block truncate text-sm ${chat.unread ? "text-slate-200" : "text-slate-400"}`}>
            {chat.lastMessage ? `${chat.lastMessage.senderId === myId ? "You: " : ""}${chat.lastMessage.body}` : "Say hi 👋"}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          {chat.lastMessage && <span className="text-xs text-slate-500">{timeLabel(chat.lastMessage.createdAt).replace(/^Yesterday .*/, "Yesterday")}</span>}
          {chat.unread > 0 && <span className="min-w-5 rounded-full bg-rose-500 px-1.5 text-center text-[11px] font-bold leading-5 text-white">{chat.unread}</span>}
        </span>
      </Link>)}
    </div>}
  </div>;
}
