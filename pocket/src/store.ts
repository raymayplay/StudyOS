// All study data lives on this phone (localStorage). Nothing is uploaded except chat messages and AI requests.
import { useSyncExternalStore } from "react";

export type Course = { id: string; code: string; name: string; color: string; notes: string };
export type ClassMeeting = { id: string; courseId: string; day: number; start: string; end: string; room: string; teacher: string };
export type Task = { id: string; courseId: string; kind: "assignment" | "exam"; title: string; due: string; priority: "Low" | "Medium" | "High"; done: boolean; notes: string };
export type Session = { id: string; courseId: string; title: string; topic: string; at: string; minutes: number; done: boolean };
export type Settings = { name: string; geminiKey: string; model: string; studyDays: number[]; studyStart: number; studyEnd: number; periodProfile: "ygu" | "icla"; professorMode: boolean };
export type Account = { token: string; id: string; username: string; displayName: string };

export type Data = {
  version: 1;
  courses: Course[];
  classes: ClassMeeting[];
  tasks: Task[];
  sessions: Session[];
  settings: Settings;
  account: Account | null;
  onboarded: boolean;
};

const KEY = "studyos-pocket";
export const DEFAULT_MODEL = "gemini-3.8-flash";
export const colors = ["#8b5cf6", "#0ea5e9", "#10b981", "#f59e0b", "#f43f5e", "#14b8a6", "#6366f1"];

export const emptyData = (): Data => ({
  version: 1,
  courses: [],
  classes: [],
  tasks: [],
  sessions: [],
  settings: { name: "", geminiKey: "", model: DEFAULT_MODEL, studyDays: [1, 2, 3, 4, 5], studyStart: 9, studyEnd: 21, periodProfile: "ygu", professorMode: false },
  account: null,
  onboarded: false,
});

function load(): Data {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyData();
    const parsed = JSON.parse(raw) as Partial<Data>;
    const base = emptyData();
    return { ...base, ...parsed, settings: { ...base.settings, ...parsed.settings } };
  } catch {
    return emptyData();
  }
}

let state: Data = load();
const listeners = new Set<() => void>();

export function getData() {
  return state;
}

export function update(change: (draft: Data) => Data | void) {
  const copy: Data = structuredClone(state);
  state = change(copy) ?? copy;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked: keep working in memory.
  }
  listeners.forEach((listener) => listener());
}

export function replaceData(next: Data) {
  update(() => ({ ...emptyData(), ...next, settings: { ...emptyData().settings, ...next.settings } }));
}

export function useData() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

export const newId = () => crypto.randomUUID();

export function courseOf(data: Data, courseId: string) {
  return data.courses.find((course) => course.id === courseId);
}

/** Ask iOS to keep this site's storage (it may otherwise clear data from unused web apps). */
export async function requestPersistentStorage() {
  try {
    await navigator.storage?.persist?.();
  } catch {
    // Not supported: data still saves normally.
  }
}
