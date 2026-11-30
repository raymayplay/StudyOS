import Link from "next/link";

import { ChatThread } from "@/components/social/chat-thread";
import { requireUser } from "@/lib/auth";
import { areFriends, getUser } from "@/lib/social";

export const metadata = { title: "Chat · StudyOS" };

export default async function ChatPage({ params }: { params: Promise<{ userId: string }> }) {
  const user = await requireUser();
  const { userId } = await params;
  const friend = getUser(userId);
  if (!friend || !areFriends(user.id, friend.id)) {
    return <div className="mx-auto max-w-md py-16 text-center">
      <p className="text-lg font-medium text-white">You can only chat with friends</p>
      <p className="mt-2 text-sm text-slate-400">Send them a friend request first. Once they accept, you can message each other.</p>
      <Link href="/friends" className="mt-5 inline-flex rounded-full bg-violet-500 px-5 py-2.5 text-sm font-semibold text-white">Go to Friends</Link>
    </div>;
  }
  return <ChatThread myId={user.id} friend={friend} />;
}
