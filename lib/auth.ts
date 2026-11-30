import "server-only";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { SESSION_COOKIE, SESSION_MAX_AGE } from "@/lib/session-cookie";
import { userFromToken, type PublicUser } from "@/lib/social";

/** The signed-in website user, or null. */
export async function getCurrentUser(): Promise<PublicUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? null;
  return userFromToken(token);
}

/** For pages and server actions: anyone signed in. */
export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** For pages and server actions that touch the study workspace: the owner only. */
export async function requireOwner() {
  const user = await requireUser();
  if (!user.isOwner) redirect("/chats");
  return user;
}

/** For route handlers: returns an error response unless the owner is signed in. */
export async function ownerGuard(): Promise<Response | null> {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in to StudyOS first." }, { status: 401 });
  if (!user.isOwner) return Response.json({ error: "Only the owner can use the study workspace." }, { status: 403 });
  return null;
}

export async function setSessionCookie(token: string) {
  const forwardedProto = (await headers()).get("x-forwarded-proto");
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    // Hosted behind HTTPS: secure cookie. Plain-HTTP local network use keeps working.
    secure: forwardedProto === "https",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}
