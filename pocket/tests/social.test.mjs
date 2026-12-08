import assert from "node:assert/strict";
import { test } from "node:test";

import { MemoryKV, Social } from "../server/social.ts";

async function setup() {
  const social = new Social(new MemoryKV());
  const moksh = await social.register("moksh", "Moksh", "correct-horse");
  const alice = await social.register("alice", "Alice Tanaka", "battery-staple");
  return { social, me: moksh.user, her: alice.user, myToken: moksh.token };
}

test("usernames are unique (case-insensitive) and passwords are checked", async () => {
  const { social, myToken } = await setup();
  await assert.rejects(social.register("MOKSH", "x", "password123"), /taken/);
  await assert.rejects(social.register("ab", "x", "password123"), /3–24/);
  await assert.rejects(social.login("moksh", "wrong-password"), /Wrong username or password/);
  assert.equal((await social.login("@Moksh", "correct-horse")).user.username, "moksh");
  assert.equal((await social.authenticate(myToken)).username, "moksh");
  await social.logout(myToken);
  await assert.rejects(social.authenticate(myToken), /Sign in again/);
});

test("friend request, accept, and adding back", async () => {
  const { social, me, her } = await setup();
  assert.deepEqual((await social.search(me, "ali")).map((user) => [user.username, user.relation]), [["alice", "none"]]);
  assert.equal((await social.request(me, "alice")).status, "requested");
  assert.equal((await social.search(me, "ali"))[0].relation, "requested");
  assert.deepEqual((await social.friends(her)).incoming.map((user) => user.username), ["moksh"]);
  await social.accept(her, me.id);
  assert.deepEqual((await social.friends(me)).friends.map((user) => user.username), ["alice"]);
  await social.remove(me, her.id);
  assert.equal((await social.friends(her)).friends.length, 0);
  // If they already asked you, adding them back makes you friends.
  await social.request(her, "moksh");
  assert.equal((await social.request(me, "alice")).status, "friend");
  await assert.rejects(social.request(me, "nobody"), /No one is called/);
  await assert.rejects(social.request(me, "moksh"), /yourself/);
});

test("chat only between friends, with unread counts and read receipts", async () => {
  const { social, me, her } = await setup();
  await assert.rejects(social.send(me, her.id, "hi"), /only chat with friends/);
  await social.request(me, "alice");
  await social.accept(her, me.id);
  const first = await social.send(me, her.id, "Library at 3? 📚");
  assert.deepEqual((await social.chats(her)).map((chat) => [chat.unread, chat.lastMessage?.body]), [[1, "Library at 3? 📚"]]);
  assert.equal((await social.messages(me, her.id)).readUpTo, "");
  const herView = await social.messages(her, me.id);
  assert.deepEqual(herView.messages.map((message) => message.body), ["Library at 3? 📚"]);
  assert.equal((await social.chats(her))[0].unread, 0);
  assert.equal((await social.messages(me, her.id, first.id)).readUpTo, first.id);
  const reply = await social.send(her, me.id, "Yes! こんにちは");
  const newer = await social.messages(me, her.id, first.id);
  assert.deepEqual(newer.messages.map((message) => message.id), [reply.id]);
  await assert.rejects(social.send(me, her.id, "   "), /Type a message/);
});
