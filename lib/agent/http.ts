import "server-only";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { runAgent, type AgentEvent, type RunInput } from "@/lib/agent/runner";

const attachmentSchema = z.object({ name: z.string().trim().min(1).max(200), text: z.string().min(1).max(120_000) });

/** Body accepted by the web and mobile agent endpoints: a new message, or approval decisions. */
export const agentRequestSchema = z.union([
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

export function toRunInput(data: z.infer<typeof agentRequestSchema>): RunInput {
  return "message" in data
    ? { kind: "message", conversationId: data.conversationId, content: data.message, attachments: data.attachments }
    : { kind: "approval", conversationId: data.conversationId, decisions: data.approvals };
}

/** Stream agent events as server-sent events (`data: {json}\n\n`). */
export function agentStreamResponse(input: RunInput) {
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
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" },
  });
}
