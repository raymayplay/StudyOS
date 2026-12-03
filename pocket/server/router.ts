// Routes for the StudyOS API (accounts, friends, chat, study rooms, assistant).
// Shared by the Netlify function and the local test server.
import type { Assistant } from "./ai.ts";
import type { Rooms } from "./rooms.ts";
import { ApiError, Social } from "./social.ts";

export type Services = { social: Social; rooms: Rooms; assistant: Assistant };

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

async function body(req: Request, limit = 20_000): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > limit) throw new ApiError("That request is too large.", 413);
  try {
    const parsed: unknown = text ? JSON.parse(text) : {};
    return typeof parsed === "object" && parsed !== null ? parsed as Record<string, unknown> : {};
  } catch {
    throw new ApiError("Send valid JSON.");
  }
}

const str = (value: unknown) => (typeof value === "string" ? value : "");
const num = (value: unknown) => (typeof value === "number" ? value : undefined);

export async function handleApi(req: Request, { social, rooms, assistant }: Services): Promise<Response> {
  const url = new URL(req.url);
  const [first, second, third, fourth] = url.pathname.replace(/^\/api\//, "").split("/").filter(Boolean).map(decodeURIComponent);
  const token = /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") ?? "")?.[1] ?? null;
  const method = req.method;

  try {
    if (first === "auth" && second === "register" && method === "POST") {
      const data = await body(req);
      return json(await social.register(str(data.username), str(data.displayName), str(data.password)), 201);
    }
    if (first === "auth" && second === "login" && method === "POST") {
      const data = await body(req);
      return json(await social.login(str(data.username), str(data.password)));
    }
    if (first === "auth" && second === "logout" && method === "POST") {
      if (token) await social.logout(token);
      return json({ ok: true });
    }

    const me = await social.authenticate(token);

    // ----- Assistant (no API key needed) -----
    if (first === "ai" && method === "POST") return json(await assistant.run(me, await body(req, 400_000)));

    // ----- Profile & friends -----
    if (first === "me" && method === "GET") return json({ user: me });
    if (first === "me" && method === "PATCH") return json({ user: await social.updateName(me, str((await body(req)).displayName)) });
    if (first === "users" && second === "search") return json({ users: await social.search(me, url.searchParams.get("q") ?? "") });
    if (first === "friends" && !second && method === "GET") return json(await social.friends(me));
    if (first === "friends" && second === "request" && method === "POST") return json(await social.request(me, str((await body(req)).username)));
    if (first === "friends" && second && third === "accept" && method === "POST") {
      await social.accept(me, second);
      return json({ ok: true });
    }
    if (first === "friends" && second && (third === "decline" || !third) && (method === "POST" || method === "DELETE")) {
      await social.remove(me, second);
      return json({ ok: true });
    }

    // ----- Chat -----
    if (first === "chats" && !second) return json({ chats: await social.chats(me) });
    if (first === "chats" && second && method === "GET") return json(await social.messages(me, second, url.searchParams.get("after") ?? ""));
    if (first === "chats" && second && method === "POST") return json({ message: await social.send(me, second, str((await body(req)).body)) }, 201);

    // ----- Study rooms -----
    if (first === "rooms") {
      if (!second && method === "GET") return json(await rooms.overview(me, (await social.friends(me)).friends.map((friend) => friend.id)));
      if (!second && method === "POST") return json(await rooms.create(me, str((await body(req)).name)), 201);
      if (second === "join" && method === "POST") return json(await rooms.join(me, str((await body(req)).code)));
      if (second && !third && method === "GET") return json(await rooms.state(me, second, url.searchParams.get("after") ?? ""));
      if (second && third === "leave" && method === "POST") {
        await rooms.leave(me, second);
        return json({ ok: true });
      }
      if (second && third === "queue" && !fourth && method === "POST") return json(await rooms.addSong(me, second, str((await body(req)).link)), 201);
      if (second && third === "queue" && fourth && method === "DELETE") return json(await rooms.removeSong(me, second, fourth));
      if (second && third === "advance" && method === "POST") return json(await rooms.advance(me, second, str((await body(req)).key)));
      if (second && third === "timer" && method === "POST") {
        const data = await body(req);
        return json(await rooms.setTimer(me, second, str(data.action), num(data.focusMin), num(data.breakMin)));
      }
      if (second && third === "messages" && method === "POST") return json({ message: await rooms.sendMessage(me, second, str((await body(req)).body)) }, 201);
      if (second && third === "invite" && method === "POST") {
        // Invite a friend by sending them the room code in chat.
        const data = await body(req);
        const state = await rooms.state(me, second);
        await social.send(me, str(data.friendId), `📚 Join my study room "${state.room.name}" in StudyOS: open Rooms → Join → code ${state.room.code}`);
        return json({ ok: true });
      }
    }

    return json({ error: "Not found." }, 404);
  } catch (error) {
    if (error instanceof ApiError) return json({ error: error.message }, error.status);
    console.error("StudyOS API error", error);
    return json({ error: "Something went wrong on the server. Try again." }, 500);
  }
}
