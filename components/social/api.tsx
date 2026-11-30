// Browser helpers for the friends/chat API (the session cookie authenticates the request).

export type SocialUser = { id: string; username: string; displayName: string; isOwner: boolean };
export type SearchResult = SocialUser & { relation: "none" | "requested" | "incoming" | "friend" };
export type ChatMessage = { id: number; senderId: string; body: string; createdAt: string; read: boolean };
export type ChatSummary = { friend: SocialUser; lastMessage: ChatMessage | null; unread: number };
export type FriendLists = { friends: SocialUser[]; incoming: SocialUser[]; outgoing: SocialUser[] };

export async function socialApi<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/mobile/${path}`, {
      method: init?.method ?? "GET",
      headers: { "Content-Type": "application/json" },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    });
  } catch {
    throw new Error("You're offline or StudyOS can't be reached.");
  }
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  // Session expired: reloading lets the server send you to the sign-in page.
  if (response.status === 401) window.location.reload();
  if (!response.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

/** Tell the navigation to refresh its unread/request badges. */
export function notifySocialChanged() {
  window.dispatchEvent(new Event("studyos:social-changed"));
}

const hues = [262, 199, 160, 38, 340, 174, 220];
export function Avatar({ user, size = 44 }: { user: Pick<SocialUser, "username" | "displayName">; size?: number }) {
  const hue = hues[[...user.username].reduce((sum, char) => sum + char.charCodeAt(0), 0) % hues.length];
  const initials = user.displayName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "?";
  return <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-full font-bold" style={{ width: size, height: size, fontSize: size * 0.36, background: `hsl(${hue} 70% 55% / 0.18)`, color: `hsl(${hue} 75% 65%)` }}>{initials}</span>;
}

export function timeLabel(iso: string) {
  const date = new Date(iso);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toDateString() === date.toDateString();
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return sameDay ? time : yesterday ? `Yesterday ${time}` : `${date.toLocaleDateString([], { month: "short", day: "numeric" })} ${time}`;
}
