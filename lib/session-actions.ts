"use server";

import { redirect } from "next/navigation";

import { clearSessionCookie, setSessionCookie } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { SESSION_COOKIE } from "@/lib/session-cookie";
import { SocialError, login, logout, register } from "@/lib/social";
import { cookies } from "next/headers";

export type AuthFormState = { error: string; mode: "signin" | "register" };

export async function authenticate(previous: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const mode = formData.get("mode") === "register" ? "register" : "signin";
  const username = String(formData.get("username") || "").trim().replace(/^@/, "");
  const password = String(formData.get("password") || "");
  if (!username || !password) return { mode, error: "Enter your username and password." };
  const limit = checkRateLimit(`web-${mode}:${mode === "register" ? "all" : username.toLowerCase()}`, mode === "register" ? 10 : 8, 60_000);
  if (!limit.allowed) return { mode, error: `Too many attempts. Try again in ${limit.retryAfterSeconds} seconds.` };

  let destination = "/";
  try {
    const result = mode === "register"
      ? register(username, String(formData.get("displayName") || ""), password, String(formData.get("setupCode") || ""))
      : login(username, password);
    await setSessionCookie(result.token);
    destination = result.user.isOwner ? "/" : "/chats";
  } catch (error) {
    return { mode, error: error instanceof SocialError ? error.message : "Something went wrong. Try again." };
  }
  void previous;
  redirect(destination);
}

export async function signOut() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token) logout(token);
  await clearSessionCookie();
  redirect("/login");
}
