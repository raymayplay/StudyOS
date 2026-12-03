import "server-only";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { agentRequestSchema, agentStreamResponse, toRunInput } from "@/lib/agent/http";
import { conversationForDisplay } from "@/lib/agent/runner";
import { db, getAssignments, getCourseMeetings, getCourses, getExams, getSettings, getStudySessions } from "@/lib/db";
import { readSessionCookie } from "@/lib/session-cookie";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  SocialError,
  getMessages,
  listChats,
  listFriends,
  login,
  logout,
  register,
  removeFriend,
  respondToRequest,
  searchUsers,
  sendFriendRequest,
  sendMessage,
  updateProfile,
  userFromToken,
  type PublicUser,
} from "@/lib/social";

const MAX_BODY_BYTES = 400_000;
const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

type Context = { request: Request; segments: string[]; token: string | null; user: PublicUser | null };

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const fail = (message: string, status: number) => json({ error: message }, status);

async function readBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  if (Number(request.headers.get("content-length") || 0) > MAX_BODY_BYTES) throw new SocialError("That request is too large.", 413);
  let raw: unknown;
  try {
    const text = await request.text();
    if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) throw new SocialError("That request is too large.", 413);
    raw = text ? JSON.parse(text) : {};
  } catch (error) {
    if (error instanceof SocialError) throw error;
    throw new SocialError("Send valid JSON.");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new SocialError(parsed.error.issues[0]?.message ?? "Invalid request.");
  return parsed.data;
}

function limit(key: string, max: number, windowMs = 60_000) {
  const result = checkRateLimit(key, max, windowMs);
  if (!result.allowed) throw new SocialError(`Too many attempts. Try again in ${result.retryAfterSeconds} seconds.`, 429);
}

function requireUser(context: Context) {
  if (!context.user) throw new SocialError("Sign in again.", 401);
  return context.user;
}

function requireOwner(context: Context) {
  const user = requireUser(context);
  if (!user.isOwner) throw new SocialError("Only the owner of this StudyOS server can open its study workspace.", 403);
  return user;
}

function todayIn(timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
}

function overview() {
  const settings = getSettings();
  const timeZone = settings.timezone || "Asia/Tokyo";
  const today = todayIn(timeZone);
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
  const courses = getCourses();
  const courseById = new Map(courses.map((course) => [course.id, course]));
  const meetingRows = getCourseMeetings().map((meeting) => {
    const course = courseById.get(meeting.course_id);
    return { id: meeting.id, dayOfWeek: meeting.day_of_week, day: days[meeting.day_of_week], start: meeting.start_time, end: meeting.end_time, location: meeting.location, courseCode: course?.code ?? "", courseName: course?.name ?? "", color: course?.color ?? "#8b5cf6" };
  });
  const deadlines = [
    ...getExams().map((exam) => ({ id: exam.id, kind: "exam", title: exam.title, dueDate: exam.date.slice(0, 10), courseCode: courseById.get(exam.course_id)?.code ?? "", completed: false })),
    ...getAssignments().map((assignment) => ({ id: assignment.id, kind: "assignment", title: assignment.title, dueDate: assignment.due_date.slice(0, 10), courseCode: courseById.get(assignment.course_id)?.code ?? "", completed: Boolean(assignment.is_completed), priority: assignment.priority })),
  ].filter((item) => !item.completed && (item.kind === "assignment" || item.dueDate >= today))
    .sort((left, right) => left.dueDate.localeCompare(right.dueDate))
    .slice(0, 30);
  return {
    today, weekday: days[weekday], timeZone,
    todaysClasses: meetingRows.filter((meeting) => meeting.dayOfWeek === weekday),
    timetable: meetingRows,
    deadlines,
    studySessions: getStudySessions().filter((session) => session.status !== "completed").slice(0, 10).map((session) => ({ id: session.id, title: session.title, topic: session.topic, scheduledAt: session.scheduled_at, minutes: session.duration_minutes, courseCode: courseById.get(session.course_id)?.code ?? "" })),
    counts: { courses: courses.length },
  };
}

const credentials = z.object({ username: z.string().trim().min(1, "Enter your username.").max(24), password: z.string().min(1, "Enter your password.").max(200) });

async function route(context: Context): Promise<Response> {
  const { request, segments } = context;
  const method = request.method;
  const [first, second, third] = segments;

  // ----- Auth -----
  if (first === "auth" && second === "register" && method === "POST") {
    limit("mobile-register", 10);
    const body = await readBody(request, credentials.extend({ displayName: z.string().max(60).default(""), setupCode: z.string().max(200).default("") }));
    return json(register(body.username, body.displayName, body.password, body.setupCode), 201);
  }
  if (first === "auth" && second === "login" && method === "POST") {
    const body = await readBody(request, credentials);
    limit(`mobile-login:${body.username.toLowerCase()}`, 8);
    return json(login(body.username, body.password));
  }
  if (first === "auth" && second === "logout" && method === "POST") {
    if (context.token) logout(context.token);
    return json({ ok: true });
  }
  if (first === "me" && !second) {
    const user = requireUser(context);
    if (method === "GET") return json({ user, server: { name: process.env.NEXT_PUBLIC_APP_NAME || "StudyOS" } });
    if (method === "PATCH") {
      const body = await readBody(request, z.object({ displayName: z.string().max(60) }));
      updateProfile(user.id, body.displayName);
      return json({ user: { ...user, displayName: body.displayName.trim() } });
    }
  }

  // ----- Owner workspace -----
  if (first === "overview" && method === "GET") {
    requireOwner(context);
    return json(overview());
  }
  if (first === "assignments" && second && third === "complete" && method === "POST") {
    requireOwner(context);
    const body = await readBody(request, z.object({ completed: z.boolean() }));
    const result = db.prepare("UPDATE assignments SET is_completed = ?, updated_at = datetime('now') WHERE id = ?").run(body.completed ? 1 : 0, second);
    if (!result.changes) throw new SocialError("That assignment no longer exists.", 404);
    revalidatePath("/", "layout");
    return json({ ok: true });
  }
  if (first === "agent") {
    requireOwner(context);
    if (method === "GET" && second) {
      const conversation = z.string().uuid().safeParse(second).success ? conversationForDisplay(second) : null;
      return conversation ? json(conversation) : fail("Unknown conversation.", 404);
    }
    if (method === "POST" && !second) {
      limit("ai-agent", Number(process.env.AI_RATE_LIMIT_MAX || 20), Number(process.env.AI_RATE_LIMIT_WINDOW_MS || 60_000));
      const body = await readBody(request, agentRequestSchema);
      return agentStreamResponse(toRunInput(body));
    }
  }

  // ----- Friends -----
  if (first === "users" && second === "search" && method === "GET") {
    const user = requireUser(context);
    return json({ users: searchUsers(user.id, new URL(request.url).searchParams.get("q") || "") });
  }
  if (first === "friends") {
    const user = requireUser(context);
    if (!second && method === "GET") return json(listFriends(user.id));
    if (second === "request" && method === "POST") {
      limit(`friend-request:${user.id}`, 30);
      const body = await readBody(request, z.object({ username: z.string().trim().min(1, "Enter a username.").max(24) }));
      return json(sendFriendRequest(user.id, body.username.replace(/^@/, "")));
    }
    if (second && (third === "accept" || third === "decline") && method === "POST") {
      respondToRequest(user.id, second, third === "accept");
      return json({ ok: true });
    }
    if (second && !third && method === "DELETE") {
      removeFriend(user.id, second);
      return json({ ok: true });
    }
  }

  // ----- Chat -----
  if (first === "chats") {
    const user = requireUser(context);
    if (!second && method === "GET") return json({ chats: listChats(user.id) });
    if (second && !third && method === "GET") {
      const after = Number(new URL(request.url).searchParams.get("after") || 0);
      return json(getMessages(user.id, second, Number.isFinite(after) ? after : 0));
    }
    if (second && !third && method === "POST") {
      limit(`chat-send:${user.id}`, 60);
      const body = await readBody(request, z.object({ body: z.string().max(4000, "Messages are limited to 4,000 characters.") }));
      return json({ message: sendMessage(user.id, second, body.body) }, 201);
    }
  }

  return fail("Not found.", 404);
}

/** Entry point for /api/mobile/[...path]: resolves the bearer token and dispatches. */
export async function handleMobileRequest(request: Request, segments: string[]) {
  const header = request.headers.get("authorization") || "";
  // The iPhone app sends a bearer token; the website sends its session cookie.
  const token = /^Bearer\s+(.+)$/i.exec(header)?.[1]?.trim() || readSessionCookie(request.headers.get("cookie"));
  try {
    return await route({ request, segments, token, user: userFromToken(token) });
  } catch (error) {
    if (error instanceof SocialError) return fail(error.message, error.status);
    console.error("Mobile API error", error);
    return fail("Something went wrong on the StudyOS server.", 500);
  }
}
