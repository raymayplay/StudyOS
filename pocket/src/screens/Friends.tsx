import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, MessageCircle, Search, UserPlus, Users, X } from "lucide-react";

import { api, signIn, type FriendLists, type SearchResult, type User } from "../social";
import { useData } from "../store";
import { Avatar, Button, Empty, Field, inputClass, Row, Screen, Section, Toast } from "../ui";

/** One StudyOS account (username + password) unlocks the assistant, friends, chat, and study rooms. */
export function AccountForm({ intro }: { intro?: string }) {
  const data = useData();
  const [mode, setMode] = useState<"register" | "login">("register");
  const [username, setUsername] = useState("");
  const [name, setName] = useState(data.settings.name);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      await signIn(mode, username, password, name);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return <div className="rounded-2xl bg-surface p-5">
    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent"><Users className="h-6 w-6" /></div>
    <h2 className="mt-3 text-xl font-semibold">{mode === "register" ? "Create your free account" : "Welcome back"}</h2>
    <p className="mt-1 text-sm text-muted">{mode === "register" ? (intro ?? "Just a username and password. It turns on the AI assistant, friends, chat, and study rooms. Your courses and deadlines stay private on your phone.") : "Sign in to your StudyOS account."}</p>
    <form onSubmit={(event) => { event.preventDefault(); void submit(); }} className="mt-4 space-y-3">
      <Field label="Username"><input value={username} onChange={(event) => setUsername(event.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="moksh" className={inputClass} required /></Field>
      {mode === "register" && <Field label="Your name (friends see this)"><input value={name} onChange={(event) => setName(event.target.value)} placeholder="Moksh" className={inputClass} /></Field>}
      <Field label="Password" hint={mode === "register" ? "At least 8 characters. You'll need it on a new phone." : undefined}><input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={mode === "register" ? "new-password" : "current-password"} className={inputClass} required /></Field>
      {error && <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
      <Button type="submit" disabled={busy} className="w-full py-3">{busy ? "One moment…" : mode === "register" ? "Create account" : "Sign in"}</Button>
    </form>
    <button type="button" onClick={() => { setMode(mode === "register" ? "login" : "register"); setError(""); }} className="mt-3 w-full text-center text-sm font-medium text-accent">{mode === "register" ? "I already have an account" : "Create a new account"}</button>
  </div>;
}

/** Shown on Friends/Chats/Rooms until the student has an account. */
export function AccountGate({ title }: { title: string }) {
  return <Screen title={title}><AccountForm /></Screen>;
}

export function Friends({ onChat, onChanged, onBack }: { onChat: (friend: User) => void; onChanged: () => void; onBack: () => void }) {
  const data = useData();
  const account = data.account!;
  const [lists, setLists] = useState<FriendLists | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [toast, setToast] = useState("");
  const [error, setError] = useState("");
  const latest = useRef("");

  const load = useCallback(async () => {
    try {
      setLists(await api<FriendLists>("friends"));
      setError("");
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, []);

  useEffect(() => {
    const first = window.setTimeout(load, 0);
    const timer = window.setInterval(load, 15_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const search = useCallback(async (value: string) => {
    const term = value.trim().replace(/^@/, "");
    latest.current = term;
    if (term.length < 2) return setResults([]);
    try {
      const found = await api<{ users: SearchResult[] }>(`users/search?q=${encodeURIComponent(term)}`);
      if (latest.current === term) setResults(found.users);
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void search(query), 300);
    return () => window.clearTimeout(timer);
  }, [query, search]);

  async function act(run: () => Promise<unknown>, message: string) {
    try {
      await run();
      if (message) setToast(message);
    } catch (failure) {
      setError((failure as Error).message);
    }
    await load();
    await search(query);
    onChanged();
  }

  const add = (username: string) => act(async () => {
    const result = await api<{ status: string }>("friends/request", { method: "POST", body: { username } });
    setToast(result.status === "friend" ? `You're now friends with @${username}!` : `Request sent to @${username}`);
  }, "");

  const searching = query.trim().replace(/^@/, "").length >= 2;

  return <Screen title="Friends" action={<button type="button" onClick={onBack} className="mb-1 rounded-full bg-surface px-3 py-2 text-sm font-medium text-accent">Chats</button>}>
    <div className="flex items-center justify-between rounded-2xl bg-surface px-4 py-3">
      <span className="text-sm text-muted">Your username <span className="font-semibold text-ink">@{account.username}</span></span>
      <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(account.username); setToast("Copied. Send it to friends!"); } catch { setToast(`Your username is @${account.username}`); } }} className="flex items-center gap-1 text-sm font-medium text-accent"><Copy className="h-4 w-4" /> Copy</button>
    </div>

    <form onSubmit={(event) => { event.preventDefault(); const name = query.trim().replace(/^@/, ""); if (name) void add(name); }} className="relative">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" />
      <input value={query} onChange={(event) => setQuery(event.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="send" placeholder="Add a friend by username" aria-label="Add a friend by username" className={`${inputClass} pl-11`} />
    </form>

    {error && <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}

    {searching && <Section title="People">
      {results.length === 0 ? <Row><span className="text-sm text-muted">No one found. Check the spelling, or ask for their exact username.</span></Row>
        : results.map((user) => <Row key={user.id}>
          <Avatar name={user.displayName} seed={user.username} />
          <span className="min-w-0 flex-1"><span className="block truncate font-medium">{user.displayName}</span><span className="block text-sm text-muted">@{user.username}</span></span>
          {user.relation === "friend" && <Button kind="soft" onClick={() => onChat(user)}>Message</Button>}
          {user.relation === "requested" && <span className="text-sm text-muted">Requested</span>}
          {user.relation === "incoming" && <Button onClick={() => act(() => api(`friends/${user.id}/accept`, { method: "POST" }), `You're now friends with ${user.displayName}!`)}>Accept</Button>}
          {user.relation === "none" && <Button onClick={() => add(user.username)}><UserPlus className="h-4 w-4" /> Add</Button>}
        </Row>)}
    </Section>}

    {!searching && lists && <>
      {lists.incoming.length > 0 && <Section title={`Friend requests (${lists.incoming.length})`}>
        {lists.incoming.map((user) => <Row key={user.id}>
          <Avatar name={user.displayName} seed={user.username} />
          <span className="min-w-0 flex-1"><span className="block truncate font-medium">{user.displayName}</span><span className="block text-sm text-muted">@{user.username} wants to be friends</span></span>
          <button type="button" aria-label={`Decline ${user.displayName}`} onClick={() => act(() => api(`friends/${user.id}/decline`, { method: "POST" }), "")} className="rounded-full bg-surface-2 p-2 text-muted"><X className="h-5 w-5" /></button>
          <button type="button" aria-label={`Accept ${user.displayName}`} onClick={() => act(() => api(`friends/${user.id}/accept`, { method: "POST" }), `You're now friends with ${user.displayName}!`)} className="rounded-full bg-accent p-2 text-white dark:text-[#05070f]"><Check className="h-5 w-5" /></button>
        </Row>)}
      </Section>}

      <Section title={`Friends (${lists.friends.length})`}>
        {lists.friends.length === 0 ? <Empty icon={<UserPlus className="h-6 w-6" />} title="Find your classmates" text="Type a username above to send a friend request. Once they accept, you can chat." />
          : lists.friends.map((friend) => <Row key={friend.id}>
            <Avatar name={friend.displayName} seed={friend.username} />
            <button type="button" onClick={() => onChat(friend)} className="min-w-0 flex-1 text-left"><span className="block truncate font-medium">{friend.displayName}</span><span className="block text-sm text-muted">@{friend.username}</span></button>
            <button type="button" aria-label={`Message ${friend.displayName}`} onClick={() => onChat(friend)} className="rounded-full p-2 text-accent"><MessageCircle className="h-5 w-5" /></button>
            <button type="button" aria-label={`Remove ${friend.displayName}`} onClick={() => { if (confirm(`Remove ${friend.displayName} from friends?`)) void act(() => api(`friends/${friend.id}`, { method: "DELETE" }), `Removed ${friend.displayName}`); }} className="rounded-full p-2 text-muted"><X className="h-4 w-4" /></button>
          </Row>)}
      </Section>

      {lists.outgoing.length > 0 && <Section title="Sent requests">
        {lists.outgoing.map((user) => <Row key={user.id}>
          <Avatar name={user.displayName} seed={user.username} />
          <span className="min-w-0 flex-1"><span className="block truncate font-medium">{user.displayName}</span><span className="block text-sm text-muted">@{user.username} · waiting</span></span>
          <Button kind="plain" onClick={() => act(() => api(`friends/${user.id}`, { method: "DELETE" }), "Request cancelled")}>Cancel</Button>
        </Row>)}
      </Section>}
    </>}
    {!lists && !error && <p className="px-2 text-sm text-muted">Loading…</p>}
    {toast && <Toast text={toast} />}
  </Screen>;
}
