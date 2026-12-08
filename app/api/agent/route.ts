import { z } from "zod";

import { agentRequestSchema, agentStreamResponse, toRunInput } from "@/lib/agent/http";
import { conversationForDisplay } from "@/lib/agent/runner";
import { checkRateLimit } from "@/lib/rate-limit";
import { ownerGuard } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 400_000;

export async function GET(request: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!z.string().uuid().safeParse(id).success) return Response.json({ error: "Unknown conversation." }, { status: 404 });
  const conversation = conversationForDisplay(id);
  return conversation ? Response.json(conversation) : Response.json({ error: "Unknown conversation." }, { status: 404 });
}

export async function POST(request: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  if (Number(request.headers.get("content-length") || 0) > MAX_BODY_BYTES) {
    return Response.json({ error: "That message or attachment is too large. Attach a smaller page or paste only the relevant part." }, { status: 413 });
  }
  const rateLimit = checkRateLimit("ai-agent", Number(process.env.AI_RATE_LIMIT_MAX || 20), Number(process.env.AI_RATE_LIMIT_WINDOW_MS || 60_000));
  if (!rateLimit.allowed) {
    return Response.json({ error: `Too many AI requests. Try again in ${rateLimit.retryAfterSeconds} seconds.` }, { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } });
  }

  let raw: unknown;
  try {
    const body = await request.text();
    if (Buffer.byteLength(body, "utf8") > MAX_BODY_BYTES) return Response.json({ error: "That message or attachment is too large." }, { status: 413 });
    raw = JSON.parse(body);
  } catch {
    return Response.json({ error: "Send a valid message." }, { status: 400 });
  }
  const parsed = agentRequestSchema.safeParse(raw);
  if (!parsed.success) return Response.json({ error: "Enter a message under 4,000 characters (up to 3 attachments)." }, { status: 400 });

  return agentStreamResponse(toRunInput(parsed.data));
}
