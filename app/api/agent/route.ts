import { revalidatePath } from "next/cache";
import { z } from "zod";

import { conversationForDisplay, runAgent, type AgentEvent } from "@/lib/agent/runner";
import { checkRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 400_000;

const attachmentSchema = z.object({ name: z.string().trim().min(1).max(200), text: z.string().min(1).max(120_000) });
const requestSchema = z.union([
  z.object({
    conversationId: z.string().uuid().optional(),
    message: z.string().trim().min(1).max(4000),
    attachments: z.array(attachmentSchema).max(3).default([]),
  }),
  z.object({
    conversationId: z.string().uuid(),
    approvals: z.record(z.string().max(120), z.boolean()),
  }),
]);

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!z.string().uuid().safeParse(id).success) return Response.json({ error: "Unknown conversation." }, { status: 404 });
  const conversation = conversationForDisplay(id);
  return conversation ? Response.json(conversation) : Response.json({ error: "Unknown conversation." }, { status: 404 });
}

export async function POST(request: Request) {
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
  const parsed = requestSchema.safeParse(raw);
  if (!parsed.success) return Response.json({ error: "Enter a message under 4,000 characters (up to 3 attachments)." }, { status: 400 });

  const input = "message" in parsed.data
    ? { kind: "message" as const, conversationId: parsed.data.conversationId, content: parsed.data.message, attachments: parsed.data.attachments }
    : { kind: "approval" as const, conversationId: parsed.data.conversationId, decisions: parsed.data.approvals };

  const abortController = new AbortController();
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: AgentEvent) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      try {
        for await (const event of runAgent(input, abortController.signal)) {
          if (event.type === "done" && event.changed) revalidatePath("/", "layout");
          send(event);
        }
      } catch (error) {
        if (!abortController.signal.aborted) send({ type: "error", message: error instanceof Error ? error.message : "The agent stopped unexpectedly." });
      } finally {
        if (!abortController.signal.aborted) controller.close();
      }
    },
    cancel() {
      abortController.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
