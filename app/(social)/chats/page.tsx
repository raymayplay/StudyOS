import { ChatList } from "@/components/social/chat-list";
import { requireUser } from "@/lib/auth";

export const metadata = { title: "Chats · StudyOS" };

export default async function ChatsPage() {
  const user = await requireUser();
  return <ChatList myId={user.id} />;
}
