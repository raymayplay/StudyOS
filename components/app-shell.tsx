import Sidebar from "@/components/sidebar";
import { StudyAgent } from "@/components/study-agent";
import type { PublicUser } from "@/lib/social";

/** Navigation + page frame shared by the workspace and the friends/chat pages. */
export function AppShell({ user, children }: { user: PublicUser; children: React.ReactNode }) {
  return <>
    <a className="skip-link" href="#main-content">Skip to content</a>
    <div className="mx-auto flex min-h-screen max-w-[1800px] flex-col md:flex-row">
      <Sidebar user={{ displayName: user.displayName, username: user.username, isOwner: user.isOwner }} />
      <main id="main-content" className="app-main min-w-0 flex-1 px-4 pb-28 pt-4 sm:px-6 md:px-8 md:py-8">{children}</main>
    </div>
    {user.isOwner && <StudyAgent />}
  </>;
}
