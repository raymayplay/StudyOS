"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Copy, MessageCircle, Search, UserPlus, X } from "lucide-react";

import { Avatar, notifySocialChanged, socialApi, type FriendLists, type SearchResult, type SocialUser } from "@/components/social/api";

export function FriendsPanel({ me }: { me: { username: string } }) {
  const [lists, setLists] = useState<FriendLists | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [notice, setNotice] = useState<{ text: string; tone: "ok" | "error" } | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<SocialUser | null>(null);
  const latestQuery = useRef("");

  const load = useCallback(async () => {
    try {
      setLists(await socialApi<FriendLists>("friends"));
    } catch (error) {
      setNotice({ text: (error as Error).message, tone: "error" });
    }
  }, []);

  useEffect(() => {
    // Initial load and gentle polling so new requests appear on their own.
    const first = window.setTimeout(load, 0);
    const timer = window.setInterval(load, 15_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [load]);

  const search = useCallback(async (value: string) => {
    const term = value.trim().replace(/^@/, "");
    latestQuery.current = term;
    if (term.length < 2) {
      setResults([]);
      return;
    }
    try {
      const data = await socialApi<{ users: SearchResult[] }>(`users/search?q=${encodeURIComponent(term)}`);
      if (latestQuery.current === term) setResults(data.users);
    } catch (error) {
      setNotice({ text: (error as Error).message, tone: "error" });
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void search(query), 300);
    return () => window.clearTimeout(timer);
  }, [query, search]);

  async function act(run: () => Promise<unknown>, success: string) {
    try {
      await run();
      if (success) setNotice({ text: success, tone: "ok" });
    } catch (error) {
      setNotice({ text: (error as Error).message, tone: "error" });
    }
    await load();
    await search(query);
    notifySocialChanged();
  }

  const add = (username: string) => act(async () => {
    const result = await socialApi<{ status: string }>("friends/request", { method: "POST", body: { username } });
    setNotice({ text: result.status === "friend" ? `You're now friends with @${username}!` : `Friend request sent to @${username}.`, tone: "ok" });
  }, "");
  const accept = (user: SocialUser) => act(() => socialApi(`friends/${user.id}/accept`, { method: "POST" }), `You're now friends with ${user.displayName}!`);
  const decline = (user: SocialUser) => act(() => socialApi(`friends/${user.id}/decline`, { method: "POST" }), "");
  const remove = (user: SocialUser, message: string) => act(() => socialApi(`friends/${user.id}`, { method: "DELETE" }), message);

  const searching = query.trim().replace(/^@/, "").length >= 2;
  const button = "inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold";

  return <div className="mx-auto max-w-2xl space-y-5">
    <header>
      <h1 className="text-2xl font-semibold text-white sm:text-3xl">Friends</h1>
      <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-400">
        Your username is <span className="font-semibold text-slate-200">@{me.username}</span>
        <button type="button" onClick={() => { void navigator.clipboard?.writeText(me.username); setNotice({ text: "Username copied. Send it to friends so they can add you.", tone: "ok" }); }} className="inline-flex items-center gap-1 rounded-full border border-white/10 px-2.5 py-1 text-xs text-violet-300 hover:bg-white/5"><Copy className="h-3 w-3" /> Copy</button>
      </p>
    </header>

    <form onSubmit={(event) => { event.preventDefault(); const name = query.trim().replace(/^@/, ""); if (name) void add(name); }} className="relative">
      <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
      <input value={query} onChange={(event) => setQuery(event.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="send" placeholder="Add a friend by username" aria-label="Add a friend by username" className="w-full rounded-2xl border border-white/10 bg-slate-950/60 py-3.5 pl-12 pr-12 text-base text-white placeholder:text-slate-500" />
      {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear" className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-slate-400 hover:text-white"><X className="h-4 w-4" /></button>}
    </form>

    {notice && <p role="status" className={`rounded-xl border px-3 py-2 text-sm ${notice.tone === "ok" ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-100" : "border-amber-500/30 bg-amber-500/10 text-amber-100"}`}>{notice.text}</p>}

    {searching && <section className="card rounded-3xl p-2">
      <h2 className="px-3 pb-1 pt-2 text-sm font-semibold text-white">People</h2>
      {results.length === 0 && <p className="px-3 pb-3 text-sm text-slate-400">No one found yet. Check the spelling, or ask for their exact username.</p>}
      {results.map((result) => <Row key={result.id} user={result}>
        {result.relation === "friend" && <Link href={`/chats/${result.id}`} className={`${button} bg-violet-500/15 text-violet-200`}><MessageCircle className="h-4 w-4" /> Message</Link>}
        {result.relation === "requested" && <span className={`${button} border border-white/10 text-slate-400`}>Requested</span>}
        {result.relation === "incoming" && <button type="button" onClick={() => void accept(result)} className={`${button} bg-violet-500 text-white`}>Accept</button>}
        {result.relation === "none" && <button type="button" onClick={() => void add(result.username)} className={`${button} bg-violet-500 text-white`}><UserPlus className="h-4 w-4" /> Add</button>}
      </Row>)}
    </section>}

    {!searching && lists && <>
      {lists.incoming.length > 0 && <section className="card rounded-3xl p-2">
        <h2 className="px-3 pb-1 pt-2 text-sm font-semibold text-white">Friend requests ({lists.incoming.length})</h2>
        {lists.incoming.map((user) => <Row key={user.id} user={user} subtitle={`@${user.username} wants to be friends`}>
          <button type="button" onClick={() => void decline(user)} aria-label={`Decline ${user.displayName}`} className="rounded-full p-2.5 text-slate-400 hover:bg-white/5"><X className="h-5 w-5" /></button>
          <button type="button" onClick={() => void accept(user)} aria-label={`Accept ${user.displayName}`} className="rounded-full bg-violet-500 p-2.5 text-white hover:bg-violet-400"><Check className="h-5 w-5" /></button>
        </Row>)}
      </section>}

      <section className="card rounded-3xl p-2">
        <h2 className="px-3 pb-1 pt-2 text-sm font-semibold text-white">Friends ({lists.friends.length})</h2>
        {lists.friends.length === 0 && <div className="px-3 py-6 text-center">
          <UserPlus className="mx-auto h-10 w-10 text-violet-300" />
          <p className="mt-3 font-medium text-white">Find your classmates</p>
          <p className="mt-1 text-sm text-slate-400">Type a username above to send a friend request. Once they accept, you can chat.</p>
        </div>}
        {lists.friends.map((friend) => <Row key={friend.id} user={friend} href={`/chats/${friend.id}`}>
          {confirmRemove?.id === friend.id
            ? <>
              <button type="button" onClick={() => setConfirmRemove(null)} className={`${button} text-slate-300`}>Keep</button>
              <button type="button" onClick={() => { setConfirmRemove(null); void remove(friend, `Removed ${friend.displayName}.`); }} className={`${button} bg-rose-500/90 text-white`}>Remove</button>
            </>
            : <>
              <Link href={`/chats/${friend.id}`} aria-label={`Message ${friend.displayName}`} className="rounded-full p-2.5 text-violet-300 hover:bg-white/5"><MessageCircle className="h-5 w-5" /></Link>
              <button type="button" onClick={() => setConfirmRemove(friend)} aria-label={`Remove ${friend.displayName}`} className="rounded-full p-2.5 text-slate-500 hover:bg-white/5 hover:text-slate-300"><X className="h-4 w-4" /></button>
            </>}
        </Row>)}
      </section>

      {lists.outgoing.length > 0 && <section className="card rounded-3xl p-2">
        <h2 className="px-3 pb-1 pt-2 text-sm font-semibold text-white">Sent requests</h2>
        {lists.outgoing.map((user) => <Row key={user.id} user={user} subtitle={`@${user.username} · waiting`}>
          <button type="button" onClick={() => void remove(user, "Request cancelled.")} className={`${button} text-slate-300 hover:bg-white/5`}>Cancel</button>
        </Row>)}
      </section>}
    </>}
    {!lists && !notice && <p className="text-sm text-slate-400">Loading…</p>}
  </div>;
}

function Row({ user, subtitle, href, children }: { user: SocialUser; subtitle?: string; href?: string; children: React.ReactNode }) {
  const body = <>
    <Avatar user={user} />
    <span className="min-w-0 flex-1">
      <span className="block truncate font-medium text-white">{user.displayName}</span>
      <span className="block truncate text-sm text-slate-400">{subtitle ?? `@${user.username}`}</span>
    </span>
  </>;
  return <div className="flex items-center gap-3 rounded-2xl px-3 py-2.5 hover:bg-white/[0.03]">
    {href ? <Link href={href} className="flex min-w-0 flex-1 items-center gap-3">{body}</Link> : <div className="flex min-w-0 flex-1 items-center gap-3">{body}</div>}
    <div className="flex shrink-0 items-center gap-1">{children}</div>
  </div>;
}
