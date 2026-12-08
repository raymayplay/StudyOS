// Friends & chat client. Talks to this app's own /api function on Netlify.
import { getData, update } from "./store";

export type User = { id: string; username: string; displayName: string };
export type SearchResult = User & { relation: "none" | "requested" | "incoming" | "friend" };
export type Message = { id: string; senderId: string; body: string; createdAt: string };
export type ChatSummary = { friend: User; lastMessage: Message | null; unread: number };
export type FriendLists = { friends: User[]; incoming: User[]; outgoing: User[] };

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const token = getData().account?.token;
  let response: Response;
  try {
    response = await fetch(`/api/${path}`, {
      method: init?.method ?? "GET",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    });
  } catch {
    throw new ApiError("No internet connection. Chat needs internet.", 0);
  }
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  if (response.status === 401 && token) {
    // Session ended (signed out elsewhere): forget it so the app asks to sign in again.
    update((draft) => void (draft.account = null));
  }
  if (!response.ok) throw new ApiError(data.error || "Something went wrong.", response.status);
  return data;
}

export async function signIn(mode: "login" | "register", username: string, password: string, displayName: string) {
  const result = await api<{ token: string; user: User }>(`auth/${mode}`, { method: "POST", body: { username, password, displayName } });
  update((draft) => void (draft.account = { token: result.token, ...result.user }));
  return result.user;
}

export async function signOut() {
  try {
    await api("auth/logout", { method: "POST" });
  } catch {
    // Signing out locally still works offline.
  }
  update((draft) => void (draft.account = null));
}
