// Friends & chat backend logic. Storage is Netlify Blobs in production and an in-memory map in tests.
// Key layout (one small record per fact, so concurrent writes never overwrite each other):
//   user/<lowercase username>        account (created with onlyIfNew, so usernames are unique)
//   uid/<userId>                     -> lowercase username
//   token/<sha256(token)>            -> { userId }
//   rel/<userId>/<otherId>           -> { status: "friend" | "outgoing" | "incoming" }
//   msg/<pair>/<time>-<senderId>-<r> -> message (append-only; time-sortable keys)
//   read/<pair>/<userId>             -> last message key that user has seen
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";

export interface KV {
  get(key: string, options: { type: "json" }): Promise<unknown>;
  setJSON(key: string, value: unknown, options?: { onlyIfNew?: boolean }): Promise<{ modified: boolean }>;
  list(options: { prefix: string }): Promise<{ blobs: Array<{ key: string }> }>;
  delete(key: string): Promise<void>;
}

export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

type Account = { id: string; username: string; displayName: string; hash: string; createdAt: string };
export type PublicUser = { id: string; username: string; displayName: string };
type Relation = { status: "friend" | "outgoing" | "incoming" };
type StoredMessage = { senderId: string; body: string; createdAt: string };

let lastMs = 0;
let sequence = 0;
/** Time-sortable key prefix: milliseconds plus a sequence number, so writes in the same millisecond keep their order. */
export function sortableStamp() {
  const now = Date.now();
  sequence = now === lastMs ? sequence + 1 : 0;
  lastMs = now;
  return `${String(now).padStart(15, "0")}${String(sequence).padStart(4, "0")}`;
}

const publicUser = (account: Account): PublicUser => ({ id: account.id, username: account.username, displayName: account.displayName });
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const pairKey = (a: string, b: string) => [a, b].sort().join("__");

function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("base64")}$${scryptSync(password, salt, 64).toString("base64")}`;
}

function verifyPassword(password: string, stored: string) {
  const [scheme, salt, key] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !key) return false;
  const expected = Buffer.from(key, "base64");
  return timingSafeEqual(expected, scryptSync(password, Buffer.from(salt, "base64"), expected.length));
}

const dummyHash = hashPassword(randomUUID());

export class Social {
  private readonly kv: KV;
  constructor(kv: KV) {
    this.kv = kv;
  }

  // ---------- Accounts ----------

  private async account(username: string) {
    return await this.kv.get(`user/${username.toLowerCase()}`, { type: "json" }) as Account | null;
  }

  async userById(id: string): Promise<PublicUser | null> {
    const username = await this.kv.get(`uid/${id}`, { type: "json" }) as string | null;
    const account = username ? await this.account(username) : null;
    return account ? publicUser(account) : null;
  }

  private async issueToken(userId: string) {
    const token = randomBytes(32).toString("base64url");
    await this.kv.setJSON(`token/${sha256(token)}`, { userId });
    return token;
  }

  async register(username: string, displayName: string, password: string) {
    const name = username.trim().replace(/^@/, "");
    if (!/^[a-zA-Z0-9_.]{3,24}$/.test(name)) throw new ApiError("Usernames are 3–24 letters, numbers, dots, or underscores.");
    if (password.length < 8 || password.length > 200) throw new ApiError("Passwords need at least 8 characters.");
    const account: Account = { id: randomUUID(), username: name, displayName: displayName.trim().slice(0, 60) || name, hash: hashPassword(password), createdAt: new Date().toISOString() };
    const { modified } = await this.kv.setJSON(`user/${name.toLowerCase()}`, account, { onlyIfNew: true });
    if (!modified) throw new ApiError("That username is taken.", 409);
    await this.kv.setJSON(`uid/${account.id}`, name.toLowerCase());
    return { token: await this.issueToken(account.id), user: publicUser(account) };
  }

  async login(username: string, password: string) {
    const account = await this.account(username.trim().replace(/^@/, ""));
    const valid = verifyPassword(password, account?.hash ?? dummyHash);
    if (!account || !valid) throw new ApiError("Wrong username or password.", 401);
    return { token: await this.issueToken(account.id), user: publicUser(account) };
  }

  async logout(token: string) {
    await this.kv.delete(`token/${sha256(token)}`);
  }

  async authenticate(token: string | null) {
    if (!token) throw new ApiError("Sign in again.", 401);
    const record = await this.kv.get(`token/${sha256(token)}`, { type: "json" }) as { userId: string } | null;
    const user = record ? await this.userById(record.userId) : null;
    if (!user) throw new ApiError("Sign in again.", 401);
    return user;
  }

  async updateName(user: PublicUser, displayName: string) {
    const name = displayName.trim().slice(0, 60);
    if (!name) throw new ApiError("Enter a name.");
    const account = await this.account(user.username);
    if (!account) throw new ApiError("Account not found.", 404);
    await this.kv.setJSON(`user/${user.username.toLowerCase()}`, { ...account, displayName: name });
    return { ...user, displayName: name };
  }

  // ---------- Friends ----------

  private async relation(me: string, other: string) {
    return await this.kv.get(`rel/${me}/${other}`, { type: "json" }) as Relation | null;
  }

  private async setRelation(me: string, other: string, mine: Relation["status"], theirs: Relation["status"]) {
    await Promise.all([this.kv.setJSON(`rel/${me}/${other}`, { status: mine }), this.kv.setJSON(`rel/${other}/${me}`, { status: theirs })]);
  }

  async search(me: PublicUser, query: string) {
    const q = query.trim().replace(/^@/, "").toLowerCase();
    if (q.length < 2 || !/^[a-z0-9_.]+$/.test(q)) return [];
    const { blobs } = await this.kv.list({ prefix: `user/${q}` });
    const results = [];
    for (const { key } of blobs.slice(0, 15)) {
      const account = await this.kv.get(key, { type: "json" }) as Account | null;
      if (!account || account.id === me.id) continue;
      const relation = await this.relation(me.id, account.id);
      results.push({ ...publicUser(account), relation: relation?.status === "friend" ? "friend" : relation?.status === "outgoing" ? "requested" : relation?.status === "incoming" ? "incoming" : "none" });
    }
    return results;
  }

  async request(me: PublicUser, username: string) {
    const target = await this.account(username.trim().replace(/^@/, ""));
    if (!target) throw new ApiError(`No one is called @${username.trim().replace(/^@/, "")}. Check the spelling.`, 404);
    if (target.id === me.id) throw new ApiError("You can't add yourself.");
    const existing = await this.relation(me.id, target.id);
    if (existing?.status === "friend") return { status: "friend" as const, user: publicUser(target) };
    if (existing?.status === "incoming") {
      await this.setRelation(me.id, target.id, "friend", "friend");
      return { status: "friend" as const, user: publicUser(target) };
    }
    await this.setRelation(me.id, target.id, "outgoing", "incoming");
    return { status: "requested" as const, user: publicUser(target) };
  }

  async accept(me: PublicUser, otherId: string) {
    if ((await this.relation(me.id, otherId))?.status !== "incoming") throw new ApiError("That friend request no longer exists.", 404);
    await this.setRelation(me.id, otherId, "friend", "friend");
  }

  /** Unfriend, cancel a sent request, or decline an incoming one. */
  async remove(me: PublicUser, otherId: string) {
    await Promise.all([this.kv.delete(`rel/${me.id}/${otherId}`), this.kv.delete(`rel/${otherId}/${me.id}`)]);
  }

  async friends(me: PublicUser) {
    const { blobs } = await this.kv.list({ prefix: `rel/${me.id}/` });
    const lists = { friends: [] as PublicUser[], incoming: [] as PublicUser[], outgoing: [] as PublicUser[] };
    for (const { key } of blobs) {
      const relation = await this.kv.get(key, { type: "json" }) as Relation | null;
      const user = relation ? await this.userById(key.slice(`rel/${me.id}/`.length)) : null;
      if (!relation || !user) continue;
      lists[relation.status === "friend" ? "friends" : relation.status].push(user);
    }
    for (const list of Object.values(lists)) list.sort((a, b) => a.displayName.localeCompare(b.displayName));
    return lists;
  }

  // ---------- Chat ----------

  private async requireFriend(me: PublicUser, otherId: string) {
    if ((await this.relation(me.id, otherId))?.status !== "friend") throw new ApiError("You can only chat with friends. Add them first.", 403);
  }

  private async messageKeys(pair: string) {
    return (await this.kv.list({ prefix: `msg/${pair}/` })).blobs.map(({ key }) => key).sort();
  }

  private async readPointer(pair: string, userId: string) {
    return (await this.kv.get(`read/${pair}/${userId}`, { type: "json" }) as string | null) ?? "";
  }

  private async loadMessages(keys: string[]) {
    const messages = await Promise.all(keys.map(async (key) => ({ key, value: await this.kv.get(key, { type: "json" }) as StoredMessage | null })));
    return messages.flatMap(({ key, value }) => value ? [{ id: key.split("/").at(-1)!, senderId: value.senderId, body: value.body, createdAt: value.createdAt }] : []);
  }

  async send(me: PublicUser, otherId: string, body: string) {
    await this.requireFriend(me, otherId);
    const text = body.trim();
    if (!text) throw new ApiError("Type a message first.");
    if (text.length > 4000) throw new ApiError("Messages are limited to 4,000 characters.");
    const pair = pairKey(me.id, otherId);
    const key = `msg/${pair}/${sortableStamp()}-${me.id}-${randomBytes(3).toString("hex")}`;
    const message: StoredMessage = { senderId: me.id, body: text, createdAt: new Date().toISOString() };
    await this.kv.setJSON(key, message);
    await this.kv.setJSON(`read/${pair}/${me.id}`, key);
    return { id: key.split("/").at(-1)!, ...message };
  }

  /** Messages after a cursor (latest 100 without one). Marks them read and reports how far the friend has read. */
  async messages(me: PublicUser, otherId: string, after = "") {
    await this.requireFriend(me, otherId);
    const pair = pairKey(me.id, otherId);
    const keys = await this.messageKeys(pair);
    const wanted = after ? keys.filter((key) => key.split("/").at(-1)! > after).slice(0, 200) : keys.slice(-100);
    const messages = await this.loadMessages(wanted);
    const latest = keys.at(-1);
    if (latest && latest > await this.readPointer(pair, me.id)) await this.kv.setJSON(`read/${pair}/${me.id}`, latest);
    const friendRead = await this.readPointer(pair, otherId);
    return { messages, readUpTo: friendRead ? friendRead.split("/").at(-1)! : "" };
  }

  async chats(me: PublicUser) {
    const { friends } = await this.friends(me);
    const chats = await Promise.all(friends.map(async (friend) => {
      const pair = pairKey(me.id, friend.id);
      const keys = await this.messageKeys(pair);
      const myPointer = await this.readPointer(pair, me.id);
      const unread = keys.filter((key) => key > myPointer && !key.includes(`-${me.id}-`)).length;
      const [lastMessage] = keys.length ? await this.loadMessages([keys.at(-1)!]) : [];
      return { friend, lastMessage: lastMessage ?? null, unread };
    }));
    return chats.sort((a, b) => (b.lastMessage?.id ?? "").localeCompare(a.lastMessage?.id ?? ""));
  }
}

/** In-memory store with the same semantics, for tests and local development. */
export class MemoryKV implements KV {
  readonly data = new Map<string, string>();
  async get(key: string) {
    const value = this.data.get(key);
    return value === undefined ? null : JSON.parse(value);
  }
  async setJSON(key: string, value: unknown, options?: { onlyIfNew?: boolean }) {
    if (options?.onlyIfNew && this.data.has(key)) return { modified: false };
    this.data.set(key, JSON.stringify(value));
    return { modified: true };
  }
  async list({ prefix }: { prefix: string }) {
    return { blobs: [...this.data.keys()].filter((key) => key.startsWith(prefix)).sort().map((key) => ({ key })) };
  }
  async delete(key: string) {
    this.data.delete(key);
  }
}
