import assert from "node:assert/strict";
import { test } from "node:test";

import { Assistant, DAILY_AI_LIMIT } from "../server/ai.ts";
import { Rooms, youtubeId } from "../server/rooms.ts";
import { MemoryKV, Social } from "../server/social.ts";

async function setup() {
  const kv = new MemoryKV();
  const social = new Social(kv);
  const rooms = new Rooms(kv, async (id) => (id === "privateVid1" ? null : `Song ${id}`));
  const me = (await social.register("moksh", "Moksh", "correct-horse")).user;
  const her = (await social.register("alice", "Alice Tanaka", "battery-staple")).user;
  return { kv, social, rooms, me, her };
}

test("YouTube links of every common shape are understood", () => {
  for (const link of ["https://youtu.be/jfKfPfyJRdk?si=abc", "https://www.youtube.com/watch?v=jfKfPfyJRdk&t=30", "https://m.youtube.com/watch?v=jfKfPfyJRdk", "https://music.youtube.com/watch?v=jfKfPfyJRdk&list=x", "https://www.youtube.com/shorts/jfKfPfyJRdk", "https://www.youtube.com/live/jfKfPfyJRdk", "jfKfPfyJRdk"]) {
    assert.equal(youtubeId(link), "jfKfPfyJRdk", link);
  }
  assert.equal(youtubeId("https://example.com/watch?v=jfKfPfyJRdk"), null);
  assert.equal(youtubeId("not a link"), null);
});

test("create, join by code, members, and leaving", async () => {
  const { rooms, me, her } = await setup();
  const room = await rooms.create(me, "Midterm grind");
  assert.match(room.code, /^[A-Z2-9]{6}$/);
  await assert.rejects(rooms.state(her, room.id), /Join the room first/);
  await assert.rejects(rooms.join(her, "ZZZZZZ"), /No room has that code/);
  await rooms.join(her, room.code.toLowerCase());
  const state = await rooms.state(her, room.id);
  assert.deepEqual(state.members.map((member) => [member.name, member.online]).sort(), [["Alice Tanaka", true], ["Moksh", true]]);
  assert.equal(state.room.isOwner, false);
  assert.equal((await rooms.overview(her, [me.id])).mine.length, 1);
  await rooms.leave(her, room.id);
  await assert.rejects(rooms.state(her, room.id), /Join the room first/);
  // A friend's live room shows up for you when you're not in it.
  assert.equal((await rooms.overview(her, [me.id])).friendsStudying[0].id, room.id);
});

test("music queue plays in order, skips once per song, and respects who may remove", async () => {
  const { rooms, me, her } = await setup();
  const room = await rooms.create(me, "Lo-fi");
  await rooms.join(her, room.code);
  await assert.rejects(rooms.addSong(me, room.id, "https://example.com"), /YouTube/);
  // A video whose title can't be looked up (e.g. some live streams) is still queued.
  const live = await rooms.addSong(me, room.id, "https://youtu.be/privateVid1");
  assert.equal(live.title, "YouTube video");
  await rooms.removeSong(me, room.id, live.key);
  const first = await rooms.addSong(me, room.id, "https://youtu.be/aaaaaaaaaaa");
  const second = await rooms.addSong(her, room.id, "https://youtu.be/bbbbbbbbbbb");
  let state = await rooms.state(me, room.id);
  assert.equal(state.nowPlaying.title, "Song aaaaaaaaaaa");
  assert.deepEqual(state.upNext.map((song) => song.addedByName), ["Alice Tanaka"]);
  // Both phones report "ended" for the same song: the room only moves on once.
  await rooms.advance(me, room.id, first.key);
  await rooms.advance(her, room.id, first.key);
  state = await rooms.state(her, room.id);
  assert.equal(state.nowPlaying.key, second.key);
  assert.equal(state.upNext.length, 0);
  const third = await rooms.addSong(me, room.id, "https://youtu.be/ccccccccccc");
  await assert.rejects(rooms.removeSong(her, room.id, third.key), /Only the person who added/);
  await rooms.removeSong(me, room.id, third.key);
  assert.equal((await rooms.state(me, room.id)).upNext.length, 0);
  await rooms.advance(me, room.id, second.key);
  assert.equal((await rooms.state(me, room.id)).nowPlaying, null);
});

test("shared timer starts, pauses, and flips focus → break when time is up", async () => {
  const { kv, rooms, me } = await setup();
  const room = await rooms.create(me, "Focus");
  let timer = await rooms.setTimer(me, room.id, "start");
  assert.equal(timer.running, true);
  timer = await rooms.setTimer(me, room.id, "pause");
  assert.equal(timer.running, false);
  assert.ok(timer.remainingMs > 24 * 60_000);
  await rooms.setTimer(me, room.id, "start");
  // Pretend the focus block ended a moment ago.
  const stored = await kv.get(`room/${room.id}/timer`);
  await kv.setJSON(`room/${room.id}/timer`, { ...stored, endsAt: Date.now() - 1000 });
  const state = await rooms.state(me, room.id);
  assert.equal(state.timer.phase, "break");
  assert.ok(state.timer.endsAt > Date.now());
  const lengths = await rooms.setTimer(me, room.id, "lengths", 50, 10);
  assert.deepEqual([lengths.focusMin, lengths.breakMin], [50, 10]);
});

test("built-in AI requires sign-in content and enforces the daily allowance", async () => {
  const { kv, me } = await setup();
  let calls = 0;
  const assistant = new Assistant(kv, async () => { calls += 1; return { role: "model", parts: [{ text: "hi" }] }; });
  await assert.rejects(assistant.run(me, { contents: [] }), /Send the conversation/);
  const result = await assistant.run(me, { contents: [{ role: "user", parts: [{ text: "hello" }] }], tools: [], systemInstruction: "x" });
  assert.equal(result.remainingToday, DAILY_AI_LIMIT - 1);
  const day = new Date().toISOString().slice(0, 10);
  for (let i = 0; i < DAILY_AI_LIMIT; i += 1) await kv.setJSON(`aiuse/${me.id}/${day}/fill-${i}`, 1);
  await assert.rejects(assistant.run(me, { contents: [{ role: "user", parts: [{ text: "again" }] }] }), /today's/);
  assert.equal(calls, 1);
});
