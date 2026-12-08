// "StudyOS logs in for you": the UNIPA login is kept on this phone only (not in backups) and sent
// to StudyOS's own server just for the moment it signs in. The server never stores it.
import { useSyncExternalStore } from "react";

import { api } from "./social";

export type UnipaLogin = { url: string; userId: string; password: string; lastSync?: string };
export type UnipaSyncResult = { text: string; pages: number; files: number; source: string };

const KEY = "studyos-unipa-login";
const listeners = new Set<() => void>();
let cached: UnipaLogin | null | undefined;

export function getUnipaLogin(): UnipaLogin | null {
  if (cached !== undefined) return cached;
  try {
    const raw = localStorage.getItem(KEY);
    cached = raw ? JSON.parse(raw) as UnipaLogin : null;
  } catch {
    cached = null;
  }
  return cached;
}

export function setUnipaLogin(login: UnipaLogin | null) {
  cached = login;
  try {
    if (login) localStorage.setItem(KEY, JSON.stringify(login));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage unavailable: keep it for this session only.
  }
  listeners.forEach((listener) => listener());
}

export function useUnipaLogin() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, getUnipaLogin);
}

/** Signs in to UNIPA through StudyOS's server and returns every page it could read. */
export async function syncUnipa(login: UnipaLogin | null = getUnipaLogin()) {
  if (!login) throw new Error("Save your UNIPA login first (Settings → UNIPA → StudyOS signs in for you).");
  const result = await api<UnipaSyncResult>("unipa/sync", { method: "POST", body: { url: login.url, userId: login.userId, password: login.password } });
  setUnipaLogin({ ...login, lastSync: new Date().toISOString() });
  return result;
}
