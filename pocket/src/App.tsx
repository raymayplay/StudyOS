import { useCallback, useEffect, useState } from "react";
import { CalendarCheck, GraduationCap, Headphones, Home, MessageCircle, Sparkles } from "lucide-react";

import { api, type ChatSummary, type FriendLists, type User } from "./social";
import { requestPersistentStorage, useData } from "./store";
import { Assistant } from "./screens/Assistant";
import { Chats, ChatThread } from "./screens/Chats";
import { AccountGate, Friends } from "./screens/Friends";
import { Plan } from "./screens/Plan";
import { RoomView, Rooms } from "./screens/Rooms";
import { Settings, Welcome } from "./screens/Settings";
import { Today } from "./screens/Today";
import { SchoolClass } from "./screens/SchoolClass";
import { Teach, TeachClass } from "./screens/Teach";
import { Badge } from "./ui";

type Tab = "today" | "plan" | "assistant" | "rooms" | "chats" | "friends" | "teach";

// Professor mode swaps Rooms for Teach (attendance, roster, notes).
const professorTabs: Array<{ id: Tab; label: string; icon: typeof Home }> = [
  { id: "teach", label: "Teach", icon: GraduationCap },
  { id: "today", label: "Today", icon: Home },
  { id: "plan", label: "Plan", icon: CalendarCheck },
  { id: "assistant", label: "Assistant", icon: Sparkles },
  { id: "chats", label: "Chats", icon: MessageCircle },
];

const studentTabs: Array<{ id: Tab; label: string; icon: typeof Home }> = [
  { id: "today", label: "Today", icon: Home },
  { id: "plan", label: "Plan", icon: CalendarCheck },
  { id: "assistant", label: "Assistant", icon: Sparkles },
  { id: "rooms", label: "Rooms", icon: Headphones },
  { id: "chats", label: "Chats", icon: MessageCircle },
];

export default function App() {
  const data = useData();
  const [tab, setTab] = useState<Tab>(() => (new URLSearchParams(window.location.search).has("unipa") ? "assistant" : "today"));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [openChat, setOpenChat] = useState<User | null>(null);
  const [openRoom, setOpenRoom] = useState<string | null>(null);
  const [openClass, setOpenClass] = useState<string | null>(null);
  const tabs = data.settings.professorMode ? professorTabs : studentTabs;
  // Arrived from the UNIPA "Send to StudyOS" panel (?unipa=1): open the assistant ready to import.
  const [unipaHint, setUnipaHint] = useState(() => new URLSearchParams(window.location.search).has("unipa"));
  const [badges, setBadges] = useState({ chats: 0, friends: 0 });
  const signedIn = Boolean(data.account);

  useEffect(() => {
    void requestPersistentStorage();
    if (window.location.search) window.history.replaceState(null, "", window.location.pathname);
  }, []);

  // Netlify's free plan shows a "Powered by Netlify" badge at the bottom of the screen.
  // It can't (and shouldn't) be hidden, so lift the tab bar above it instead.
  useEffect(() => {
    const measure = () => {
      const badge = document.getElementById("nl-badge-frame");
      const rect = badge?.getBoundingClientRect();
      const visible = rect && rect.height > 0 && rect.top < window.innerHeight && getComputedStyle(badge!).display !== "none";
      const space = visible ? Math.max(Math.round(window.innerHeight - rect.top), 0) : 0;
      document.documentElement.style.setProperty("--badge-space", `${Math.min(space, 120)}px`);
    };
    measure();
    const observer = new MutationObserver(measure);
    observer.observe(document.body, { childList: true, subtree: false, attributes: true, attributeFilter: ["style", "class"] });
    const timer = window.setInterval(measure, 2000);
    window.addEventListener("resize", measure);
    return () => { observer.disconnect(); window.clearInterval(timer); window.removeEventListener("resize", measure); };
  }, []);

  const refreshBadges = useCallback(async () => {
    if (!signedIn) return setBadges({ chats: 0, friends: 0 });
    try {
      const [chats, friends] = await Promise.all([api<{ chats: ChatSummary[] }>("chats"), api<FriendLists>("friends")]);
      setBadges({ chats: chats.chats.reduce((sum, chat) => sum + chat.unread, 0), friends: friends.incoming.length });
    } catch {
      // Offline: keep the last badges.
    }
  }, [signedIn]);

  useEffect(() => {
    const first = window.setTimeout(refreshBadges, 0);
    const timer = window.setInterval(refreshBadges, 15_000);
    const onVisible = () => document.visibilityState === "visible" && void refreshBadges();
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.clearTimeout(first); window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [refreshBadges]);

  if (!data.onboarded) return <Welcome onDone={() => setTab("today")} />;

  const go = (next: Tab) => {
    // Tapping a tab (even the current one) returns to its main screen, like iOS apps.
    setOpenChat(null);
    setOpenRoom(null);
    setOpenClass(null);
    setTab(next);
    void refreshBadges();
  };
  const chatWith = (friend: User) => {
    setTab("chats");
    setOpenChat(friend);
  };

  return <div className="h-full">
    <main className="h-full overflow-y-auto">
      {tab === "today" && (openClass ? <SchoolClass classId={openClass} onBack={() => setOpenClass(null)} /> : <Today onAsk={() => go("assistant")} onSettings={() => setSettingsOpen(true)} onPlan={() => go("plan")} onOpenClass={signedIn ? setOpenClass : undefined} />)}
      {tab === "teach" && (!signedIn ? <AccountGate title="Teach" /> : openClass ? <TeachClass classId={openClass} onBack={() => setOpenClass(null)} /> : <Teach onOpen={setOpenClass} />)}
      {tab === "plan" && <Plan />}
      {tab === "assistant" && <Assistant unipaHint={unipaHint} onUnipaHintSeen={() => setUnipaHint(false)} />}
      {tab === "rooms" && (!signedIn ? <AccountGate title="Rooms" /> : openRoom ? <RoomView roomId={openRoom} onBack={() => setOpenRoom(null)} /> : <Rooms onOpen={setOpenRoom} />)}
      {tab === "chats" && (!signedIn ? <AccountGate title="Chats" /> : openChat ? <ChatThread friend={openChat} onBack={() => { setOpenChat(null); void refreshBadges(); }} onRead={refreshBadges} /> : <Chats onOpen={setOpenChat} onFindFriends={() => go("friends")} friendRequests={badges.friends} />)}
      {tab === "friends" && (!signedIn ? <AccountGate title="Friends" /> : <Friends onChat={chatWith} onChanged={refreshBadges} onBack={() => go("chats")} />)}
    </main>

    <nav aria-label="Tabs" className="tabbar safe-bottom fixed inset-x-0 z-30 border-t border-line bg-bg/90 backdrop-blur-xl">
      <div className="mx-auto flex max-w-xl">
        {tabs.map(({ id, label, icon: Icon }) => {
          const active = tab === id || (id === "chats" && tab === "friends");
          const count = id === "chats" ? badges.chats + badges.friends : 0;
          return <button key={id} type="button" onClick={() => go(id)} aria-current={active ? "page" : undefined} className={`relative flex flex-1 flex-col items-center gap-0.5 pb-1.5 pt-2 ${active ? "text-accent" : "text-muted"}`}>
            <span className="relative"><Icon className="h-6 w-6" strokeWidth={active ? 2.4 : 1.8} />{count > 0 && <span className="absolute -right-3 -top-1.5"><Badge count={count} /></span>}</span>
            <span className="text-[10.5px] font-medium">{label}</span>
          </button>;
        })}
      </div>
    </nav>

    {settingsOpen && <Settings onClose={() => setSettingsOpen(false)} />}
  </div>;
}
