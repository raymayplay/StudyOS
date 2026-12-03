import "server-only";

import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";

import { db } from "@/lib/db";

export type PublicUser = { id: string; username: string; displayName: string; isOwner: boolean };

type UserRow = { id: string; username: string; display_name: string; password_hash: string; is_owner: number };

export class SocialError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const toPublic = (row: Pick<UserRow, "id" | "username" | "display_name" | "is_owner">): PublicUser => ({
  id: row.id, username: row.username, displayName: row.display_name, isOwner: Boolean(row.is_owner),
});

// ---------- Passwords & tokens ----------

function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

function verifyPassword(password: string, stored: string) {
  const [scheme, salt, key] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !key) return false;
  const expected = Buffer.from(key, "base64");
  const actual = scryptSync(password, Buffer.from(salt, "base64"), expected.length);
  return timingSafeEqual(expected, actual);
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

function issueToken(userId: string) {
  const token = randomBytes(32).toString("base64url");
  db.prepare("INSERT INTO auth_tokens (token_hash, user_id) VALUES (?, ?)").run(hashToken(token), userId);
  return token;
}

// A fixed hash so failed logins for unknown usernames take as long as real ones.
const dummyHash = hashPassword(randomBytes(12).toString("hex"));

// ---------- Accounts ----------

export function validateUsername(username: string) {
  if (!/^[a-z0-9_.]{3,24}$/i.test(username)) throw new SocialError("Usernames are 3–24 letters, numbers, dots, or underscores.");
}

export function hasAnyUser() {
  return Boolean(db.prepare("SELECT 1 FROM users LIMIT 1").get());
}

/** True when the next account will become the owner and STUDYOS_SETUP_CODE must be entered. */
export function ownerSetupCodeRequired() {
  return !hasAnyUser() && Boolean(process.env.STUDYOS_SETUP_CODE?.trim());
}

function setupCodeMatches(code: string) {
  const expected = Buffer.from(process.env.STUDYOS_SETUP_CODE?.trim() ?? "");
  const actual = Buffer.from(code.trim());
  return expected.length > 0 && expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function register(username: string, displayName: string, password: string, setupCode = "") {
  validateUsername(username);
  // On a public server, only the person holding the setup code may create the owner account.
  if (ownerSetupCodeRequired() && !setupCodeMatches(setupCode)) {
    throw new SocialError("Enter the setup code from your server settings to create the owner account.", 403);
  }
  const name = displayName.trim().slice(0, 60) || username;
  if (password.length < 8 || password.length > 200) throw new SocialError("Passwords must be at least 8 characters.");
  if (db.prepare("SELECT 1 FROM users WHERE username = ?").get(username)) throw new SocialError("That username is taken.", 409);
  const id = randomUUID();
  // The first account on a StudyOS host owns its study workspace.
  const isOwner = (db.prepare("SELECT COUNT(*) AS count FROM users").get() as { count: number }).count === 0;
  db.prepare("INSERT INTO users (id, username, display_name, password_hash, is_owner) VALUES (?, ?, ?, ?, ?)")
    .run(id, username, name, hashPassword(password), isOwner ? 1 : 0);
  return { token: issueToken(id), user: { id, username, displayName: name, isOwner } };
}

export function login(username: string, password: string) {
  const row = db.prepare("SELECT * FROM users WHERE username = ?").get(username) as UserRow | undefined;
  const valid = verifyPassword(password, row?.password_hash ?? dummyHash);
  if (!row || !valid) throw new SocialError("Wrong username or password.", 401);
  return { token: issueToken(row.id), user: toPublic(row) };
}

export function logout(token: string) {
  db.prepare("DELETE FROM auth_tokens WHERE token_hash = ?").run(hashToken(token));
}

export function userFromToken(token: string | null): PublicUser | null {
  if (!token) return null;
  const row = db.prepare(
    "SELECT u.id, u.username, u.display_name, u.is_owner FROM auth_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ?",
  ).get(hashToken(token)) as UserRow | undefined;
  if (!row) return null;
  db.prepare("UPDATE auth_tokens SET last_used_at = datetime('now') WHERE token_hash = ?").run(hashToken(token));
  return toPublic(row);
}

export function updateProfile(userId: string, displayName: string) {
  const name = displayName.trim().slice(0, 60);
  if (!name) throw new SocialError("Enter a display name.");
  db.prepare("UPDATE users SET display_name = ? WHERE id = ?").run(name, userId);
}

export function getUser(userId: string): PublicUser | null {
  const row = db.prepare("SELECT id, username, display_name, is_owner FROM users WHERE id = ?").get(userId) as UserRow | undefined;
  return row ? toPublic(row) : null;
}

// ---------- Friends ----------

type FriendshipRow = { id: string; requester_id: string; addressee_id: string; status: "pending" | "accepted" };

function friendshipBetween(a: string, b: string) {
  return db.prepare(
    "SELECT * FROM friendships WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)",
  ).get(a, b, b, a) as FriendshipRow | undefined;
}

export function areFriends(a: string, b: string) {
  return friendshipBetween(a, b)?.status === "accepted";
}

export function searchUsers(userId: string, query: string) {
  const q = query.trim().replace(/[%_\\]/g, (char) => `\\${char}`);
  if (q.length < 2) return [];
  const rows = db.prepare(
    `SELECT id, username, display_name, is_owner FROM users
     WHERE id != ? AND (username LIKE ? ESCAPE '\\' OR display_name LIKE ? ESCAPE '\\')
     ORDER BY username LIMIT 20`,
  ).all(userId, `${q}%`, `%${q}%`) as UserRow[];
  return rows.map((row) => {
    const friendship = friendshipBetween(userId, row.id);
    const relation = !friendship ? "none" : friendship.status === "accepted" ? "friend" : friendship.requester_id === userId ? "requested" : "incoming";
    return { ...toPublic(row), relation };
  });
}

export function sendFriendRequest(userId: string, username: string) {
  const target = db.prepare("SELECT * FROM users WHERE username = ?").get(username.trim()) as UserRow | undefined;
  if (!target) throw new SocialError(`No one is called @${username.trim()} on this server.`, 404);
  if (target.id === userId) throw new SocialError("You can't add yourself.");
  const existing = friendshipBetween(userId, target.id);
  if (existing?.status === "accepted") return { status: "friend" as const, user: toPublic(target) };
  if (existing && existing.requester_id === target.id) {
    // They already asked you: adding them back accepts.
    db.prepare("UPDATE friendships SET status = 'accepted', updated_at = datetime('now') WHERE id = ?").run(existing.id);
    return { status: "friend" as const, user: toPublic(target) };
  }
  if (!existing) db.prepare("INSERT INTO friendships (id, requester_id, addressee_id) VALUES (?, ?, ?)").run(randomUUID(), userId, target.id);
  return { status: "requested" as const, user: toPublic(target) };
}

export function respondToRequest(userId: string, otherUserId: string, accept: boolean) {
  const request = friendshipBetween(userId, otherUserId);
  if (!request || request.status !== "pending" || request.addressee_id !== userId) throw new SocialError("That friend request no longer exists.", 404);
  if (accept) db.prepare("UPDATE friendships SET status = 'accepted', updated_at = datetime('now') WHERE id = ?").run(request.id);
  else db.prepare("DELETE FROM friendships WHERE id = ?").run(request.id);
}

/** Unfriend, cancel a sent request, or decline an incoming one. */
export function removeFriend(userId: string, otherUserId: string) {
  const friendship = friendshipBetween(userId, otherUserId);
  if (friendship) db.prepare("DELETE FROM friendships WHERE id = ?").run(friendship.id);
}

export function listFriends(userId: string) {
  const rows = db.prepare(
    `SELECT f.requester_id, f.addressee_id, f.status, u.id, u.username, u.display_name, u.is_owner
     FROM friendships f JOIN users u ON u.id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
     WHERE f.requester_id = ? OR f.addressee_id = ?
     ORDER BY u.display_name COLLATE NOCASE`,
  ).all(userId, userId, userId) as Array<UserRow & FriendshipRow>;
  return {
    friends: rows.filter((row) => row.status === "accepted").map(toPublic),
    incoming: rows.filter((row) => row.status === "pending" && row.addressee_id === userId).map(toPublic),
    outgoing: rows.filter((row) => row.status === "pending" && row.requester_id === userId).map(toPublic),
  };
}

// ---------- Messages ----------

type MessageRow = { id: number; sender_id: string; recipient_id: string; body: string; created_at: string; read_at: string | null };

const toMessage = (row: MessageRow) => ({ id: row.id, senderId: row.sender_id, body: row.body, createdAt: `${row.created_at.replace(" ", "T")}Z`, read: Boolean(row.read_at) });

function requireFriend(userId: string, otherUserId: string) {
  if (!areFriends(userId, otherUserId)) throw new SocialError("You can only chat with friends. Add them first.", 403);
}

export function sendMessage(userId: string, otherUserId: string, body: string) {
  requireFriend(userId, otherUserId);
  const text = body.trim();
  if (!text) throw new SocialError("Type a message first.");
  if (text.length > 4000) throw new SocialError("Messages are limited to 4,000 characters.");
  const result = db.prepare("INSERT INTO messages (sender_id, recipient_id, body) VALUES (?, ?, ?)").run(userId, otherUserId, text);
  return toMessage(db.prepare("SELECT * FROM messages WHERE id = ?").get(result.lastInsertRowid) as MessageRow);
}

/** Messages in a conversation after a cursor (newest 100 when there is no cursor). Marks received ones read. */
export function getMessages(userId: string, otherUserId: string, afterId = 0) {
  requireFriend(userId, otherUserId);
  const rows = afterId > 0
    ? db.prepare(
      `SELECT * FROM messages WHERE id > ? AND ((sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)) ORDER BY id LIMIT 200`,
    ).all(afterId, userId, otherUserId, otherUserId, userId) as MessageRow[]
    : (db.prepare(
      `SELECT * FROM messages WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?) ORDER BY id DESC LIMIT 100`,
    ).all(userId, otherUserId, otherUserId, userId) as MessageRow[]).reverse();
  db.prepare("UPDATE messages SET read_at = datetime('now') WHERE sender_id = ? AND recipient_id = ? AND read_at IS NULL").run(otherUserId, userId);
  // Highest message of mine the friend has read, so clients can update "Read" on older messages too.
  const readUpTo = (db.prepare("SELECT MAX(id) AS id FROM messages WHERE sender_id = ? AND recipient_id = ? AND read_at IS NOT NULL").get(userId, otherUserId) as { id: number | null }).id ?? 0;
  return { messages: rows.map(toMessage), readUpTo };
}

export function listChats(userId: string) {
  const { friends } = listFriends(userId);
  const last = db.prepare(
    `SELECT * FROM messages WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?) ORDER BY id DESC LIMIT 1`,
  );
  const unread = db.prepare("SELECT COUNT(*) AS count FROM messages WHERE sender_id = ? AND recipient_id = ? AND read_at IS NULL");
  return friends.map((friend) => {
    const message = last.get(userId, friend.id, friend.id, userId) as MessageRow | undefined;
    return { friend, lastMessage: message ? toMessage(message) : null, unread: (unread.get(friend.id, userId) as { count: number }).count };
  }).sort((left, right) => (right.lastMessage?.id ?? 0) - (left.lastMessage?.id ?? 0));
}
