import { FriendsPanel } from "@/components/social/friends-panel";
import { requireUser } from "@/lib/auth";

export const metadata = { title: "Friends · StudyOS" };

export default async function FriendsPage() {
  const user = await requireUser();
  return <FriendsPanel me={{ username: user.username }} />;
}
