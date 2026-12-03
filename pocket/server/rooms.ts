// Study rooms: friends study together with a shared focus timer, room chat, and a synced music queue.
// Same storage rules as chat: one small record per fact so members never overwrite each other.
//   room/<id>/meta                       { id, name, code, ownerId, createdAt }  (written once)
//   roomcode/<CODE>                      room id (onlyIfNew, so codes are unique)
//   room/<id>/member/<userId>            { name, username, joinedAt, lastSeen }  (each member writes only their own)
//   myrooms/<userId>/<roomId>            index of rooms a user joined
//   room/<id>/q/<time>-<userId>-<r>      queued song (append-only)
//   room/<id>/gone/<queueKey>            song finished, skipped, or removed
//   room/<id>/now                        { key, startedAt } currently playing
//   room/<id>/timer                      shared focus timer
//   room/<id>/msg/<time>-<userId>-<r>    room chat (append-only)
import { randomBytes, randomUUID } from "node:crypto";

import { ApiError, sortableStamp as stamp, type KV, type PublicUser } from "./social.ts";

type RoomMeta = { id: string; name: string; code: string; ownerId: string; createdAt: string };
type Member = { name: string; username: string; joinedAt: string; lastSeen: number };
type Song = { videoId: string; title: string; addedBy: string; addedByName: string };
type Now = { key: string; startedAt: number };
export type Timer = { phase: "focus" | "break"; running: boolean; endsAt: number; remainingMs: number; focusMin: number; breakMin: number };

const ONLINE_MS = 35_000;
const tail = (key: string) => key.split("/").at(-1)!;
const defaultTimer = (): Timer => ({ phase: "focus", running: false, endsAt: 0, remainingMs: 25 * 60_000, focusMin: 25, breakMin: 5 });

/** Accepts youtu.be, youtube.com/watch, /shorts, /live, /embed and music.youtube.com links (or a bare id). */
export function youtubeId(input: string) {
  const text = input.trim();
  if (/^[\w-]{11}$/.test(text)) return text;
  try {
    const url = new URL(text);
    const host = url.hostname.replace(/^www\.|^m\./, "");
    if (host === "youtu.be") return /^[\w-]{11}/.exec(url.pathname.slice(1))?.[0] ?? null;
    if (host === "youtube.com" || host === "music.youtube.com") {
      const v = url.searchParams.get("v");
      if (v && /^[\w-]{11}$/.test(v)) return v;
      return /^\/(?:shorts|live|embed)\/([\w-]{11})/.exec(url.pathname)?.[1] ?? null;
    }
  } catch {
    // Not a URL.
  }
  return null;
}

export class Rooms {
  private readonly kv: KV;
  private readonly fetchTitle: (videoId: string) => Promise<string | null>;

  constructor(kv: KV, fetchTitle: (videoId: string) => Promise<string | null>) {
    this.kv = kv;
    this.fetchTitle = fetchTitle;
  }

  private meta(roomId: string) {
    return this.kv.get(`room/${roomId}/meta`, { type: "json" }) as Promise<RoomMeta | null>;
  }

  private async requireMember(me: PublicUser, roomId: string) {
    const meta = await this.meta(roomId);
    if (!meta) throw new ApiError("This room no longer exists.", 404);
    const member = await this.kv.get(`room/${roomId}/member/${me.id}`, { type: "json" }) as Member | null;
    if (!member) throw new ApiError("Join the room first.", 403);
    return { meta, member };
  }

  private async touch(me: PublicUser, roomId: string, joinedAt?: string) {
    await this.kv.setJSON(`room/${roomId}/member/${me.id}`, { name: me.displayName, username: me.username, joinedAt: joinedAt ?? new Date().toISOString(), lastSeen: Date.now() } satisfies Member);
  }

  async create(me: PublicUser, name: string) {
    const roomName = name.trim().slice(0, 60) || `${me.displayName}'s study room`;
    const id = randomUUID();
    let code = "";
    for (let attempt = 0; attempt < 8 && !code; attempt += 1) {
      const candidate = Array.from(randomBytes(6), (byte) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[byte % 32]).join("");
      if ((await this.kv.setJSON(`roomcode/${candidate}`, id, { onlyIfNew: true })).modified) code = candidate;
    }
    if (!code) throw new ApiError("Couldn't create a room code. Try again.", 500);
    await this.kv.setJSON(`room/${id}/meta`, { id, name: roomName, code, ownerId: me.id, createdAt: new Date().toISOString() } satisfies RoomMeta);
    await this.kv.setJSON(`room/${id}/timer`, defaultTimer());
    await this.join(me, code);
    return { id, name: roomName, code };
  }

  async join(me: PublicUser, code: string) {
    const roomId = await this.kv.get(`roomcode/${code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "")}`, { type: "json" }) as string | null;
    const meta = roomId ? await this.meta(roomId) : null;
    if (!meta) throw new ApiError("No room has that code. Check it and try again.", 404);
    await this.touch(me, meta.id);
    await this.kv.setJSON(`myrooms/${me.id}/${meta.id}`, { joinedAt: new Date().toISOString() });
    return { id: meta.id, name: meta.name, code: meta.code };
  }

  async leave(me: PublicUser, roomId: string) {
    await Promise.all([this.kv.delete(`room/${roomId}/member/${me.id}`), this.kv.delete(`myrooms/${me.id}/${roomId}`)]);
  }

  private async members(roomId: string) {
    const prefix = `room/${roomId}/member/`;
    const { blobs } = await this.kv.list({ prefix });
    const members = await Promise.all(blobs.map(async ({ key }) => ({ id: key.slice(prefix.length), ...(await this.kv.get(key, { type: "json" }) as Member) })));
    const now = Date.now();
    return members.filter((member) => member.name).map((member) => ({ id: member.id, name: member.name, username: member.username, online: now - member.lastSeen < ONLINE_MS }));
  }

  /** Rooms I'm in, plus rooms where friends are studying right now. */
  async overview(me: PublicUser, friendIds: string[]) {
    const roomSummary = async (roomId: string) => {
      const meta = await this.meta(roomId);
      if (!meta) return null;
      const members = await this.members(roomId);
      return { id: meta.id, name: meta.name, code: meta.code, online: members.filter((member) => member.online).map((member) => ({ id: member.id, name: member.name })), memberCount: members.length };
    };
    const mineIds = (await this.kv.list({ prefix: `myrooms/${me.id}/` })).blobs.map(({ key }) => tail(key));
    const mine = (await Promise.all(mineIds.map(roomSummary))).filter((room) => room !== null);
    const friendRoomIds = new Set<string>();
    for (const friendId of friendIds.slice(0, 50)) {
      for (const { key } of (await this.kv.list({ prefix: `myrooms/${friendId}/` })).blobs) {
        if (!mineIds.includes(tail(key))) friendRoomIds.add(tail(key));
      }
    }
    const friendRooms = (await Promise.all([...friendRoomIds].map(roomSummary)))
      .filter((room) => room !== null && room.online.some((member) => friendIds.includes(member.id)));
    return { mine, friendsStudying: friendRooms };
  }

  private async queue(roomId: string) {
    const prefix = `room/${roomId}/q/`;
    const gonePrefix = `room/${roomId}/gone/`;
    const [queued, gone] = await Promise.all([this.kv.list({ prefix }), this.kv.list({ prefix: gonePrefix })]);
    const goneKeys = new Set(gone.blobs.map(({ key }) => key.slice(gonePrefix.length)));
    return queued.blobs.map(({ key }) => tail(key)).sort().filter((key) => !goneKeys.has(key));
  }

  private async song(roomId: string, key: string) {
    const song = await this.kv.get(`room/${roomId}/q/${key}`, { type: "json" }) as Song | null;
    return song ? { key, ...song } : null;
  }

  /** Current song, starting the next queued one if nothing valid is playing. */
  private async nowPlaying(roomId: string, waiting: string[]) {
    const now = await this.kv.get(`room/${roomId}/now`, { type: "json" }) as Now | null;
    if (now && waiting.includes(now.key)) return now;
    if (!waiting.length) return null;
    const next: Now = { key: waiting[0], startedAt: Date.now() + 1500 };
    await this.kv.setJSON(`room/${roomId}/now`, next);
    return next;
  }

  private async timer(roomId: string) {
    const timer = (await this.kv.get(`room/${roomId}/timer`, { type: "json" }) as Timer | null) ?? defaultTimer();
    // Roll over focus ↔ break automatically when the time is up.
    if (timer.running && Date.now() >= timer.endsAt) {
      let { phase, endsAt } = timer;
      while (Date.now() >= endsAt) {
        phase = phase === "focus" ? "break" : "focus";
        endsAt += (phase === "focus" ? timer.focusMin : timer.breakMin) * 60_000;
      }
      const next = { ...timer, phase, endsAt };
      await this.kv.setJSON(`room/${roomId}/timer`, next);
      return next;
    }
    return timer;
  }

  /** Full room state for polling. Also records that I'm here. */
  async state(me: PublicUser, roomId: string, afterMessage = "") {
    const { meta, member } = await this.requireMember(me, roomId);
    await this.touch(me, roomId, member.joinedAt);
    const waiting = await this.queue(roomId);
    const [members, now, timer] = await Promise.all([this.members(roomId), this.nowPlaying(roomId, waiting), this.timer(roomId)]);
    const upNextKeys = waiting.filter((key) => key !== now?.key).slice(0, 30);
    const [current, upNext] = await Promise.all([now ? this.song(roomId, now.key) : null, Promise.all(upNextKeys.map((key) => this.song(roomId, key)))]);
    const msgPrefix = `room/${roomId}/msg/`;
    const messageKeys = (await this.kv.list({ prefix: msgPrefix })).blobs.map(({ key }) => tail(key)).sort();
    const wanted = afterMessage ? messageKeys.filter((key) => key > afterMessage).slice(0, 100) : messageKeys.slice(-50);
    const messages = await Promise.all(wanted.map(async (key) => ({ id: key, ...(await this.kv.get(`${msgPrefix}${key}`, { type: "json" }) as { senderId: string; name: string; body: string; createdAt: string }) })));
    return {
      room: { id: meta.id, name: meta.name, code: meta.code, isOwner: meta.ownerId === me.id },
      serverNow: Date.now(),
      members: members.sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name)),
      nowPlaying: current && now ? { ...current, startedAt: now.startedAt } : null,
      upNext: upNext.filter((song) => song !== null),
      timer,
      messages,
    };
  }

  async addSong(me: PublicUser, roomId: string, link: string) {
    await this.requireMember(me, roomId);
    const videoId = youtubeId(link);
    if (!videoId) throw new ApiError("Paste a YouTube or YouTube Music link (Share → Copy link).");
    // Title lookup can fail for some videos (often live streams); queue them anyway.
    // If a video truly can't play, the player reports an error and the room skips it automatically.
    const title = (await this.fetchTitle(videoId)) ?? "YouTube video";
    if ((await this.queue(roomId)).length >= 100) throw new ApiError("The queue is full (100 songs).");
    const key = `${stamp()}-${me.id}-${randomBytes(3).toString("hex")}`;
    await this.kv.setJSON(`room/${roomId}/q/${key}`, { videoId, title: title.slice(0, 200), addedBy: me.id, addedByName: me.displayName } satisfies Song);
    return { key, title };
  }

  /** Move past a song (it ended or someone skipped). Only acts if that song is still the current one. */
  async advance(me: PublicUser, roomId: string, key: string) {
    await this.requireMember(me, roomId);
    const now = await this.kv.get(`room/${roomId}/now`, { type: "json" }) as Now | null;
    if (now?.key !== key) return { ok: true };
    await this.kv.setJSON(`room/${roomId}/gone/${key}`, { by: me.id, at: Date.now() });
    const next = (await this.queue(roomId))[0];
    if (next) await this.kv.setJSON(`room/${roomId}/now`, { key: next, startedAt: Date.now() + 1500 } satisfies Now);
    else await this.kv.delete(`room/${roomId}/now`);
    return { ok: true };
  }

  async removeSong(me: PublicUser, roomId: string, key: string) {
    const { meta } = await this.requireMember(me, roomId);
    const song = await this.song(roomId, key);
    if (!song) return { ok: true };
    if (song.addedBy !== me.id && meta.ownerId !== me.id) throw new ApiError("Only the person who added a song (or the room owner) can remove it.", 403);
    await this.kv.setJSON(`room/${roomId}/gone/${key}`, { by: me.id, at: Date.now() });
    return { ok: true };
  }

  async setTimer(me: PublicUser, roomId: string, action: string, focusMin?: number, breakMin?: number) {
    await this.requireMember(me, roomId);
    const timer = await this.timer(roomId);
    const now = Date.now();
    const lengths = { focusMin: Math.min(Math.max(Math.round(focusMin ?? timer.focusMin), 5), 120), breakMin: Math.min(Math.max(Math.round(breakMin ?? timer.breakMin), 1), 60) };
    let next: Timer = timer;
    if (action === "start" && !timer.running) next = { ...timer, running: true, endsAt: now + timer.remainingMs };
    else if (action === "pause" && timer.running) next = { ...timer, running: false, remainingMs: Math.max(timer.endsAt - now, 0) };
    else if (action === "reset") next = { ...defaultTimer(), ...lengths, remainingMs: lengths.focusMin * 60_000 };
    else if (action === "skip") {
      const phase = timer.phase === "focus" ? "break" : "focus";
      const duration = (phase === "focus" ? timer.focusMin : timer.breakMin) * 60_000;
      next = { ...timer, phase, endsAt: now + duration, remainingMs: duration };
    } else if (action === "lengths") next = { ...timer, ...lengths, ...(timer.running ? {} : { remainingMs: (timer.phase === "focus" ? lengths.focusMin : lengths.breakMin) * 60_000 }) };
    await this.kv.setJSON(`room/${roomId}/timer`, next);
    return next;
  }

  async sendMessage(me: PublicUser, roomId: string, body: string) {
    await this.requireMember(me, roomId);
    const text = body.trim();
    if (!text) throw new ApiError("Type a message first.");
    if (text.length > 1000) throw new ApiError("Room messages are limited to 1,000 characters.");
    const key = `${stamp()}-${me.id}-${randomBytes(3).toString("hex")}`;
    const message = { senderId: me.id, name: me.displayName, body: text, createdAt: new Date().toISOString() };
    await this.kv.setJSON(`room/${roomId}/msg/${key}`, message);
    return { id: key, ...message };
  }
}

/** Looks up a YouTube video's title (also confirms it exists and can be embedded). */
export async function youtubeTitle(videoId: string) {
  try {
    const response = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) return null;
    const data = await response.json() as { title?: string };
    return data.title ?? null;
  } catch {
    return null;
  }
}
