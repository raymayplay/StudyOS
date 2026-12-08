import { redirect } from "next/navigation";

import { LoginForm } from "@/components/login-form";
import { getCurrentUser } from "@/lib/auth";
import { hasAnyUser, ownerSetupCodeRequired } from "@/lib/social";

export const metadata = { title: "Sign in · StudyOS" };

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect(user.isOwner ? "/" : "/chats");
  const firstRun = !hasAnyUser();
  return <main className="app-main flex min-h-screen items-center justify-center px-4 py-10">
    <LoginForm firstRun={firstRun} needsSetupCode={ownerSetupCodeRequired()} />
  </main>;
}
