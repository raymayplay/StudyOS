"use client";

import { useEffect, useState } from "react";
import {
  BellRing, CalendarDays, ChartColumnBig, Clock3, LayoutDashboard, LogOut, Menu, MessageCircle, NotebookText, Settings, Sparkles, Users, X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { OpenAgentButton } from "@/components/open-agent-button";
import { ThemeToggle } from "@/components/theme-toggle";
import { signOut } from "@/lib/session-actions";

type NavItem = { href: string; label: string; icon: LucideIcon; badge?: "chats" | "friends" };
type SidebarUser = { displayName: string; username: string; isOwner: boolean };

const workspaceItems: NavItem[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/courses", label: "My Courses", icon: NotebookText },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/timetable", label: "Timetable", icon: Clock3 },
  { href: "/reminders", label: "Reminders", icon: BellRing },
  { href: "/planner", label: "AI Study Room", icon: Sparkles },
  { href: "/progress", label: "Progress", icon: ChartColumnBig },
];
const socialItems: NavItem[] = [
  { href: "/chats", label: "Chats", icon: MessageCircle, badge: "chats" },
  { href: "/friends", label: "Friends", icon: Users, badge: "friends" },
];
const settingsItem: NavItem = { href: "/settings", label: "Settings", icon: Settings };

function isActive(pathname: string, href: string) {
  return pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));
}

/** Unread messages and incoming friend requests, refreshed in the background. */
function useBadges() {
  const [badges, setBadges] = useState({ chats: 0, friends: 0 });
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const [chats, friends] = await Promise.all([
          fetch("/api/mobile/chats", { cache: "no-store" }).then((response) => response.ok ? response.json() : null),
          fetch("/api/mobile/friends", { cache: "no-store" }).then((response) => response.ok ? response.json() : null),
        ]) as [{ chats: Array<{ unread: number }> } | null, { incoming: unknown[] } | null];
        if (cancelled) return;
        setBadges({ chats: chats?.chats.reduce((sum, chat) => sum + chat.unread, 0) ?? 0, friends: friends?.incoming.length ?? 0 });
      } catch {
        // Badges are best effort.
      }
    };
    void load();
    const timer = window.setInterval(load, 15_000);
    window.addEventListener("studyos:social-changed", load);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("studyos:social-changed", load);
    };
  }, []);
  return badges;
}

function Badge({ count }: { count: number }) {
  if (count <= 0) return null;
  return <span className="ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 text-[10px] font-bold leading-5 text-white">{count > 99 ? "99+" : count}</span>;
}

export default function Sidebar({ user }: { user: SidebarUser }) {
  const pathname = usePathname();
  const badges = useBadges();
  const [moreOpen, setMoreOpen] = useState(false);
  const items = user.isOwner ? [...workspaceItems, ...socialItems, settingsItem] : socialItems;

  // Phone tab bar: the four most used places, then "More" for everything else.
  const tabItems = user.isOwner
    ? [workspaceItems[0], workspaceItems[3], socialItems[0], socialItems[1]]
    : socialItems;
  const moreItems = items.filter((item) => !tabItems.includes(item));
  // Close the More sheet whenever the page changes.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMoreOpen(false);
  }

  return (
    <>
      {/* Desktop sidebar / phone header */}
      <aside className="app-header relative z-20 w-full border-b border-white/10 bg-[#090c19]/80 px-4 py-3 backdrop-blur-xl md:sticky md:top-0 md:h-screen md:w-[248px] md:shrink-0 md:overflow-y-auto md:border-r md:border-b-0 md:p-5">
        <Link href={user.isOwner ? "/" : "/chats"} className="flex items-center gap-3 md:mb-8 md:px-2 md:py-2">
          <div className="relative flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-400 via-indigo-500 to-cyan-400 text-base font-bold text-white shadow-lg shadow-violet-950/50 md:h-10 md:w-10 md:text-lg">
            S
            <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border-2 border-[#090c19] bg-emerald-400" />
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.25em] text-violet-300">StudyOS</p>
            <h1 className="text-sm font-semibold text-white">{user.isOwner ? "Academic workspace" : `Hi, ${user.displayName.split(" ")[0]}`}</h1>
          </div>
        </Link>

        <nav aria-label="Main navigation" className="hidden md:block md:space-y-1.5">
          {items.map(({ href, label, icon: Icon, badge }) => {
            const active = isActive(pathname, href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`group flex items-center gap-3 rounded-xl border px-3 py-2.5 text-sm font-medium transition ${
                  active
                    ? "border-violet-400/20 bg-gradient-to-r from-violet-500/20 to-indigo-500/10 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                    : "border-transparent text-slate-400 hover:border-white/10 hover:bg-white/[0.04] hover:text-white"
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? "text-violet-300" : "text-slate-500 group-hover:text-slate-200"}`} />
                <span className="whitespace-nowrap">{label}</span>
                {badge && <Badge count={badges[badge]} />}
              </Link>
            );
          })}
        </nav>

        <div className="hidden md:block">
          <ThemeToggle />
          {user.isOwner && <div className="mt-6 overflow-hidden rounded-2xl border border-violet-400/15 bg-gradient-to-br from-violet-500/[0.12] via-indigo-500/[0.06] to-cyan-500/[0.08] p-4">
            <div className="mb-2 flex items-center gap-2 text-violet-200">
              <Sparkles className="h-4 w-4" />
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em]">AI agent</p>
            </div>
            <p className="text-sm leading-5 text-slate-300">Ask the agent to plan your week, set up your UNIPA timetable, or quiz you on a PDF.</p>
            <OpenAgentButton className="mt-4 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 to-indigo-500 px-3 py-2 text-xs font-semibold text-white shadow-lg shadow-violet-950/40 transition hover:brightness-110">
              Ask StudyOS <Sparkles className="h-3.5 w-3.5" />
            </OpenAgentButton>
          </div>}
          <div className="mt-6 flex items-center justify-between gap-2 rounded-2xl border border-white/10 px-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-white">{user.displayName}</p>
              <p className="truncate text-xs text-slate-500">@{user.username}{user.isOwner ? " · owner" : ""}</p>
            </div>
            <form action={signOut}><button type="submit" aria-label="Sign out" title="Sign out" className="rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-white"><LogOut className="h-4 w-4" /></button></form>
          </div>
        </div>
      </aside>

      {/* Phone bottom tab bar */}
      <nav aria-label="Tabs" className="app-tabbar fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#090c19]/95 backdrop-blur-xl md:hidden">
        <div className="mx-auto flex max-w-lg">
          {tabItems.map(({ href, label, icon: Icon, badge }) => {
            const active = isActive(pathname, href);
            return <Link key={href} href={href} aria-current={active ? "page" : undefined} className={`relative flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-medium ${active ? "text-violet-300" : "text-slate-400"}`}>
              <span className="relative"><Icon className="h-6 w-6" />{badge && badges[badge] > 0 && <span className="absolute -right-2.5 -top-1.5 min-w-4 rounded-full bg-rose-500 px-1 text-center text-[10px] font-bold leading-4 text-white">{badges[badge] > 99 ? "99+" : badges[badge]}</span>}</span>
              {label === "My Courses" ? "Courses" : label === "Dashboard" ? "Home" : label}
            </Link>;
          })}
          <button type="button" onClick={() => setMoreOpen(true)} className={`flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-medium ${moreItems.some((item) => isActive(pathname, item.href)) ? "text-violet-300" : "text-slate-400"}`}>
            <Menu className="h-6 w-6" /><span className="text-[11px] leading-4">More</span>
          </button>
        </div>
      </nav>

      {moreOpen && <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-label="More">
        <button type="button" aria-label="Close menu" onClick={() => setMoreOpen(false)} className="absolute inset-0 bg-black/50" />
        <div className="app-sheet absolute inset-x-0 bottom-0 rounded-t-3xl border-t border-white/10 bg-[#0b0f1f] p-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <p className="font-semibold text-white">{user.displayName}</p>
              <p className="text-xs text-slate-500">@{user.username}{user.isOwner ? " · owner" : ""}</p>
            </div>
            <button type="button" onClick={() => setMoreOpen(false)} aria-label="Close" className="rounded-full p-2 text-slate-400 hover:bg-white/5"><X className="h-5 w-5" /></button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {moreItems.map(({ href, label, icon: Icon }) => <Link key={href} href={href} className={`flex flex-col items-center gap-2 rounded-2xl border px-2 py-3 text-center text-xs font-medium ${isActive(pathname, href) ? "border-violet-400/30 bg-violet-500/15 text-white" : "border-white/10 text-slate-300"}`}>
              <Icon className="h-5 w-5" />{label}
            </Link>)}
          </div>
          <div className="mt-3 flex items-center justify-between gap-3">
            <ThemeToggle />
            <form action={signOut}><button type="submit" className="mt-3 inline-flex items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-sm text-slate-300 hover:bg-white/5"><LogOut className="h-4 w-4" /> Sign out</button></form>
          </div>
        </div>
      </div>}
    </>
  );
}
