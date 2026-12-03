import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft, ArrowUp, Clipboard, Coffee, DoorOpen, Headphones, LogOut, Music2, Pause, Play, Plus, RotateCcw, Share, SkipForward, Timer as TimerIcon, Trash2, UserPlus, Users, Volume2, VolumeX,
} from "lucide-react";

import { api, type FriendLists } from "../social";
import { useData } from "../store";
import { loadYouTube, type YTPlayer } from "../youtube";
import { Avatar, Button, Empty, Field, inputClass, Row, Screen, Section, Sheet, Toast } from "../ui";

type RoomSummary = { id: string; name: string; code: string; online: Array<{ id: string; name: string }>; memberCount: number };
type Song = { key: string; videoId: string; title: string; addedBy: string; addedByName: string };
type Timer = { phase: "focus" | "break"; running: boolean; endsAt: number; remainingMs: number; focusMin: number; breakMin: number };
type RoomMessage = { id: string; senderId: string; name: string; body: string; createdAt: string };
type RoomState = {
  room: { id: string; name: string; code: string; isOwner: boolean };
  serverNow: number;
  members: Array<{ id: string; name: string; username: string; online: boolean }>;
  nowPlaying: (Song & { startedAt: number }) | null;
  upNext: Song[];
  timer: Timer;
  messages: RoomMessage[];
};

// ---------- Room list ----------

export function Rooms({ onOpen }: { onOpen: (roomId: string) => void }) {
  const [overview, setOverview] = useState<{ mine: RoomSummary[]; friendsStudying: RoomSummary[] } | null>(null);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<"create" | "join" | null>(null);

  const load = useCallback(async () => {
    try {
      setOverview(await api("rooms"));
      setError("");
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, []);

  useEffect(() => {
    const first = window.setTimeout(load, 0);
    const timer = window.setInterval(load, 10_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [load]);

  const join = async (code: string) => {
    const room = await api<{ id: string }>("rooms/join", { method: "POST", body: { code } });
    onOpen(room.id);
  };

  return <Screen title="Rooms" action={<button type="button" onClick={() => setSheet("create")} aria-label="New room" className="mb-1 rounded-full bg-accent p-2 text-white dark:text-[#05070f]"><Plus className="h-5 w-5" /></button>}>
    <div className="grid grid-cols-2 gap-3">
      <button type="button" onClick={() => setSheet("create")} className="rounded-2xl bg-accent p-4 text-left text-white active:scale-[0.98] dark:text-[#05070f]"><Plus className="h-6 w-6" /><p className="mt-2 font-semibold">New room</p><p className="text-xs opacity-80">Invite friends to study</p></button>
      <button type="button" onClick={() => setSheet("join")} className="rounded-2xl bg-surface p-4 text-left active:scale-[0.98]"><DoorOpen className="h-6 w-6 text-accent" /><p className="mt-2 font-semibold">Join with code</p><p className="text-xs text-muted">6-letter room code</p></button>
    </div>

    {error && <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}

    {overview && overview.friendsStudying.length > 0 && <Section title="Friends studying now">
      {overview.friendsStudying.map((room) => <Row key={room.id}>
        <span className="relative"><Avatar name={room.online[0]?.name ?? room.name} seed={room.id} /><span className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-surface bg-ok" /></span>
        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{room.name}</span><span className="block truncate text-sm text-muted">{room.online.map((member) => member.name.split(" ")[0]).join(", ")} studying</span></span>
        <Button onClick={() => void join(room.code).catch((failure: Error) => setError(failure.message))}>Join</Button>
      </Row>)}
    </Section>}

    {overview && <Section title="Your rooms">
      {overview.mine.length === 0
        ? <Empty icon={<Headphones className="h-6 w-6" />} title="Study together" text="Make a room, share the code with friends, and focus together with a shared timer and music queue." />
        : overview.mine.map((room) => <Row key={room.id} onClick={() => onOpen(room.id)}>
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent"><Users className="h-5 w-5" /></span>
          <span className="min-w-0 flex-1"><span className="block truncate font-medium">{room.name}</span><span className="block text-sm text-muted">{room.online.length ? `${room.online.length} here now` : "Nobody here right now"} · {room.code}</span></span>
        </Row>)}
    </Section>}
    {!overview && !error && <p className="px-2 text-sm text-muted">Loading…</p>}

    {sheet === "create" && <CreateRoomSheet onClose={() => setSheet(null)} onCreated={onOpen} />}
    {sheet === "join" && <JoinRoomSheet onClose={() => setSheet(null)} onJoin={join} />}
  </Screen>;
}

function CreateRoomSheet({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const name = useData().settings.name;
  const [roomName, setRoomName] = useState(name ? `${name.split(" ")[0]}'s study room` : "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return <Sheet title="New study room" onClose={onClose}>
    <Field label="Room name"><input autoFocus value={roomName} onChange={(event) => setRoomName(event.target.value)} placeholder="Midterm grind 📚" className={inputClass} /></Field>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    <Button className="w-full py-3" disabled={busy} onClick={async () => {
      setBusy(true);
      try {
        const room = await api<{ id: string }>("rooms", { method: "POST", body: { name: roomName } });
        onCreated(room.id);
      } catch (failure) {
        setError((failure as Error).message);
        setBusy(false);
      }
    }}>{busy ? "Creating…" : "Create room"}</Button>
  </Sheet>;
}

function JoinRoomSheet({ onClose, onJoin }: { onClose: () => void; onJoin: (code: string) => Promise<void> }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  return <Sheet title="Join a room" onClose={onClose}>
    <Field label="Room code"><input autoFocus value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} placeholder="ABC123" autoCapitalize="characters" autoCorrect="off" maxLength={8} className={`${inputClass} text-center text-2xl font-bold tracking-[0.3em]`} /></Field>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    <Button className="w-full py-3" disabled={code.trim().length < 6} onClick={() => void onJoin(code).catch((failure: Error) => setError(failure.message))}>Join room</Button>
  </Sheet>;
}

// ---------- Inside a room ----------

const fmt = (ms: number) => {
  const total = Math.max(Math.ceil(ms / 1000), 0);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
};

export function RoomView({ roomId, onBack }: { roomId: string; onBack: () => void }) {
  const myId = useData().account!.id;
  const [state, setState] = useState<RoomState | null>(null);
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [inviteOpen, setInviteOpen] = useState(false);
  const offset = useRef(0);
  const lastMessage = useRef("");

  const poll = useCallback(async () => {
    try {
      const sentAt = Date.now();
      const next = await api<RoomState>(`rooms/${roomId}${lastMessage.current ? `?after=${encodeURIComponent(lastMessage.current)}` : ""}`);
      // Server clock offset (half the round trip as an estimate), so everyone's timer and music line up.
      offset.current = next.serverNow - (sentAt + Date.now()) / 2;
      setState(next);
      if (next.messages.length) {
        setMessages((current) => {
          const known = new Set(current.map((message) => message.id));
          const merged = [...current, ...next.messages.filter((message) => !known.has(message.id))].slice(-100);
          lastMessage.current = merged.at(-1)?.id ?? lastMessage.current;
          return merged;
        });
      }
      setError("");
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, [roomId]);

  useEffect(() => {
    const first = window.setTimeout(poll, 0);
    const timer = window.setInterval(poll, 3_000);
    const tick = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); window.clearInterval(tick); };
  }, [poll]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const act = async (path: string, body?: unknown, method = "POST") => {
    try {
      await api(`rooms/${roomId}/${path}`, { method, body });
      await poll();
    } catch (failure) {
      setToast((failure as Error).message);
    }
  };

  if (!state) return <div className="safe-top p-6 text-sm text-muted">{error || "Joining room…"}</div>;
  const serverNow = now + offset.current;
  const timer = state.timer;
  const remaining = timer.running ? timer.endsAt - serverNow : timer.remainingMs;
  const online = state.members.filter((member) => member.online);

  const share = async () => {
    const text = `Join my StudyOS study room "${state.room.name}" with code ${state.room.code}`;
    try {
      if (navigator.share) return await navigator.share({ text });
      await navigator.clipboard.writeText(state.room.code);
      setToast("Code copied");
    } catch {
      // Share sheet dismissed.
    }
  };

  return <div className="tabbar-space mx-auto min-h-full max-w-xl">
    <header className="safe-top sticky top-0 z-20 flex items-center gap-2 bg-bg/90 px-3 pb-2 backdrop-blur-xl">
      <button type="button" onClick={onBack} aria-label="Back to rooms" className="mt-2 rounded-full p-1.5 text-accent"><ArrowLeft className="h-6 w-6" /></button>
      <div className="mt-2 min-w-0 flex-1"><p className="truncate font-semibold">{state.room.name}</p><p className="text-xs text-muted">{online.length} studying now</p></div>
      <button type="button" onClick={() => void share()} className="mt-2 flex items-center gap-1 rounded-full bg-accent-soft px-3 py-1.5 text-sm font-bold tracking-widest text-accent"><Share className="h-4 w-4" />{state.room.code}</button>
    </header>

    <div className="space-y-4 px-4">
      {error && <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}

      {/* People */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {state.members.map((member) => <div key={member.id} className={`flex shrink-0 flex-col items-center gap-1 ${member.online ? "" : "opacity-40"}`}>
          <span className="relative"><Avatar name={member.name} seed={member.username} size={44} />{member.online && <span className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-bg bg-ok" />}</span>
          <span className="max-w-14 truncate text-[11px] text-muted">{member.id === myId ? "You" : member.name.split(" ")[0]}</span>
        </div>)}
        <button type="button" onClick={() => setInviteOpen(true)} className="flex shrink-0 flex-col items-center gap-1"><span className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-dashed border-accent/50 text-accent"><UserPlus className="h-5 w-5" /></span><span className="text-[11px] text-accent">Invite</span></button>
      </div>

      {/* Shared focus timer */}
      <div className={`rounded-3xl p-5 text-center ${timer.phase === "focus" ? "bg-accent text-white dark:text-[#05070f]" : "bg-ok text-white"}`}>
        <p className="flex items-center justify-center gap-1.5 text-sm font-semibold uppercase tracking-wider opacity-90">{timer.phase === "focus" ? <><TimerIcon className="h-4 w-4" /> Focus</> : <><Coffee className="h-4 w-4" /> Break</>}</p>
        <p className="mt-1 text-6xl font-bold tabular-nums tracking-tight">{fmt(remaining)}</p>
        <p className="mt-1 text-sm opacity-80">Shared with everyone in the room · {timer.focusMin}/{timer.breakMin} min</p>
        <div className="mt-4 flex items-center justify-center gap-3">
          <button type="button" aria-label="Reset timer" onClick={() => void act("timer", { action: "reset", focusMin: timer.focusMin, breakMin: timer.breakMin })} className="rounded-full bg-white/20 p-3"><RotateCcw className="h-5 w-5" /></button>
          <button type="button" aria-label={timer.running ? "Pause timer" : "Start timer"} onClick={() => void act("timer", { action: timer.running ? "pause" : "start" })} className="rounded-full bg-white p-4 text-ink shadow-lg">{timer.running ? <Pause className="h-7 w-7" /> : <Play className="h-7 w-7" />}</button>
          <button type="button" aria-label="Skip to next phase" onClick={() => void act("timer", { action: "skip" })} className="rounded-full bg-white/20 p-3"><SkipForward className="h-5 w-5" /></button>
        </div>
        <div className="mt-3 flex justify-center gap-2 text-xs">
          {[[25, 5], [50, 10], [90, 15]].map(([focus, rest]) => <button key={focus} type="button" onClick={() => void act("timer", { action: "lengths", focusMin: focus, breakMin: rest })} className={`rounded-full px-3 py-1 ${timer.focusMin === focus ? "bg-white/35 font-semibold" : "bg-white/15"}`}>{focus}/{rest}</button>)}
        </div>
      </div>

      <MusicPlayer state={state} serverNow={() => Date.now() + offset.current} onAdd={(link) => act("queue", { link })} onAdvance={(key) => act("advance", { key })} onRemove={(key) => act(`queue/${encodeURIComponent(key)}`, undefined, "DELETE")} myId={myId} />

      <RoomChat messages={messages} myId={myId} onSend={(body) => act("messages", { body })} />

      <Button kind="danger" className="w-full" onClick={() => { if (confirm("Leave this room? You can rejoin with the code.")) void api(`rooms/${roomId}/leave`, { method: "POST" }).then(onBack); }}><LogOut className="h-4 w-4" /> Leave room</Button>
    </div>

    {inviteOpen && <InviteSheet roomId={roomId} memberIds={state.members.map((member) => member.id)} onClose={() => setInviteOpen(false)} onSent={(name) => { setInviteOpen(false); setToast(`Invite sent to ${name}`); }} />}
    {toast && <Toast text={toast} />}
  </div>;
}

function MusicPlayer({ state, serverNow, onAdd, onAdvance, onRemove, myId }: { state: RoomState; serverNow: () => number; onAdd: (link: string) => Promise<void>; onAdvance: (key: string) => Promise<void>; onRemove: (key: string) => Promise<void>; myId: string }) {
  const host = useRef<HTMLDivElement | null>(null);
  const player = useRef<YTPlayer | null>(null);
  const [ready, setReady] = useState(false);
  const [listening, setListening] = useState(false);
  const [muted, setMuted] = useState(false);
  const [link, setLink] = useState("");
  const [loadError, setLoadError] = useState("");
  const loadedKey = useRef("");
  const current = state.nowPlaying;
  const currentRef = useRef(current);
  currentRef.current = current;

  // Create the YouTube player once.
  useEffect(() => {
    let cancelled = false;
    loadYouTube().then((YT) => {
      if (cancelled || !host.current) return;
      player.current = new YT.Player(host.current, {
        height: "100%", width: "100%",
        playerVars: { playsinline: 1, rel: 0, modestbranding: 1, controls: 0, disablekb: 1 },
        events: {
          onReady: () => setReady(true),
          onStateChange: (event) => {
            // When a song ends on anyone's phone, the room moves on to the next one.
            if (event.data === YT.PlayerState.ENDED && currentRef.current) void onAdvance(currentRef.current.key);
          },
          onError: () => { if (currentRef.current) void onAdvance(currentRef.current.key); },
        },
      });
    }).catch((error: Error) => setLoadError(error.message));
    return () => {
      cancelled = true;
      player.current?.destroy();
      player.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the song (and position) in sync with the room.
  useEffect(() => {
    const yt = player.current;
    if (!ready || !yt) return;
    if (!current) {
      if (loadedKey.current) yt.pauseVideo();
      loadedKey.current = "";
      return;
    }
    const position = Math.max((serverNow() - current.startedAt) / 1000, 0);
    if (loadedKey.current !== current.key) {
      loadedKey.current = current.key;
      if (listening) yt.loadVideoById({ videoId: current.videoId, startSeconds: position });
      else yt.cueVideoById({ videoId: current.videoId, startSeconds: position });
      return;
    }
    if (listening && yt.getPlayerState() === 1 && Math.abs(yt.getCurrentTime() - position) > 4) yt.seekTo(position, true);
  }, [current, ready, listening, serverNow, state.serverNow]);

  const startListening = () => {
    const yt = player.current;
    if (!yt || !current) return;
    // iPhone only allows sound after a tap, so this button starts playback.
    yt.seekTo(Math.max((serverNow() - current.startedAt) / 1000, 0), true);
    yt.unMute();
    yt.playVideo();
    setListening(true);
    setMuted(false);
  };

  const add = async () => {
    const value = link.trim();
    if (!value) return;
    setLink("");
    await onAdd(value);
  };

  const pasteLink = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setLink(text.trim());
    } catch {
      // Clipboard permission denied: student can paste manually.
    }
  };

  return <div className="overflow-hidden rounded-3xl bg-surface">
    <div className="flex items-center gap-2 px-4 pb-2 pt-4"><Music2 className="h-5 w-5 text-accent" /><h2 className="font-semibold">Room music</h2></div>
    <div className={`relative mx-4 aspect-video overflow-hidden rounded-2xl bg-black ${current ? "" : "hidden"}`}><div ref={host} className="h-full w-full" /></div>
    {loadError && <p className="px-4 text-sm text-danger">{loadError}</p>}
    {current ? <div className="px-4 py-3">
      <p className="line-clamp-2 font-medium">{current.title}</p>
      <p className="text-sm text-muted">Added by {current.addedBy === myId ? "you" : current.addedByName}</p>
      <div className="mt-3 flex gap-2">
        {!listening
          ? <Button className="flex-1" disabled={!ready} onClick={startListening}><Headphones className="h-4 w-4" /> Listen along</Button>
          : <Button kind="soft" className="flex-1" onClick={() => { const yt = player.current; if (!yt) return; if (muted) { yt.unMute(); yt.playVideo(); } else yt.mute(); setMuted(!muted); }}>{muted ? <><VolumeX className="h-4 w-4" /> Unmute</> : <><Volume2 className="h-4 w-4" /> Mute</>}</Button>}
        <Button kind="soft" onClick={() => void onAdvance(current.key)}><SkipForward className="h-4 w-4" /> Skip</Button>
      </div>
    </div> : <p className="px-4 pb-3 text-sm text-muted">Nothing playing. Add a song from YouTube or YouTube Music: tap Share → Copy link, then paste it below.</p>}

    {state.upNext.length > 0 && <div className="border-t border-line">
      <p className="px-4 pt-3 text-[13px] font-semibold uppercase tracking-wide text-muted">Up next</p>
      {state.upNext.map((song, index) => <div key={song.key} className="flex items-center gap-3 px-4 py-2">
        <span className="w-5 text-center text-sm text-muted">{index + 1}</span>
        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{song.title}</span><span className="block text-xs text-muted">{song.addedBy === myId ? "you" : song.addedByName}</span></span>
        {(song.addedBy === myId || state.room.isOwner) && <button type="button" aria-label={`Remove ${song.title}`} onClick={() => void onRemove(song.key)} className="rounded-full p-1.5 text-muted"><Trash2 className="h-4 w-4" /></button>}
      </div>)}
    </div>}

    <form onSubmit={(event) => { event.preventDefault(); void add(); }} className="flex gap-2 border-t border-line p-3">
      <input value={link} onChange={(event) => setLink(event.target.value)} placeholder="Paste a YouTube link to queue" autoCapitalize="none" autoCorrect="off" aria-label="YouTube link" className={`${inputClass} py-2.5`} />
      {!link && <button type="button" onClick={() => void pasteLink()} aria-label="Paste" className="rounded-xl bg-surface-2 px-3 text-muted"><Clipboard className="h-5 w-5" /></button>}
      {link && <Button type="submit"><Plus className="h-4 w-4" /> Add</Button>}
    </form>
  </div>;
}

function RoomChat({ messages, myId, onSend }: { messages: RoomMessage[]; myId: string; onSend: (body: string) => Promise<void> }) {
  const [draft, setDraft] = useState("");
  return <div className="rounded-3xl bg-surface">
    <h2 className="px-4 pt-4 font-semibold">Room chat</h2>
    <div className="max-h-72 space-y-1.5 overflow-y-auto px-4 py-3">
      {messages.length === 0 && <p className="text-sm text-muted">Say hi, or share what you're working on 👋</p>}
      {messages.map((message) => {
        const mine = message.senderId === myId;
        return <div key={message.id} className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
          {!mine && <span className="px-2 text-[11px] text-muted">{message.name}</span>}
          <p className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-1.5 text-[15px] ${mine ? "bg-accent text-white dark:text-[#05070f]" : "bg-bubble"}`}>{message.body}</p>
        </div>;
      })}
    </div>
    <form onSubmit={(event) => { event.preventDefault(); const body = draft.trim(); if (!body) return; setDraft(""); void onSend(body); }} className="flex gap-2 border-t border-line p-3">
      <input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={1000} placeholder="Message the room" aria-label="Message the room" className={`${inputClass} py-2.5`} />
      <button type="submit" disabled={!draft.trim()} aria-label="Send to room" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-white disabled:opacity-40 dark:text-[#05070f]"><ArrowUp className="h-5 w-5" /></button>
    </form>
  </div>;
}

function InviteSheet({ roomId, memberIds, onClose, onSent }: { roomId: string; memberIds: string[]; onClose: () => void; onSent: (name: string) => void }) {
  const [friends, setFriends] = useState<FriendLists["friends"] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<FriendLists>("friends").then((lists) => setFriends(lists.friends)).catch((failure: Error) => setError(failure.message));
  }, []);
  const candidates = (friends ?? []).filter((friend) => !memberIds.includes(friend.id));
  return <Sheet title="Invite friends" onClose={onClose}>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    {friends && candidates.length === 0 && <p className="text-sm text-muted">{friends.length ? "All your friends are already in this room." : "Add friends in Chats → Friends first, or share the room code."}</p>}
    {candidates.length > 0 && <Section>{candidates.map((friend) => <Row key={friend.id}>
      <Avatar name={friend.displayName} seed={friend.username} />
      <span className="min-w-0 flex-1 truncate font-medium">{friend.displayName}</span>
      <Button onClick={() => void api(`rooms/${roomId}/invite`, { method: "POST", body: { friendId: friend.id } }).then(() => onSent(friend.displayName)).catch((failure: Error) => setError(failure.message))}>Invite</Button>
    </Row>)}</Section>}
    <p className="text-xs text-muted">They get a chat message with the room code.</p>
  </Sheet>;
}
