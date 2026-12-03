// Server-side AI for the assistant: Gemini through Netlify AI Gateway, so students never need an API key.
// Only signed-in StudyOS users may call it, with a daily cap per person to protect the free credits.
import { randomBytes } from "node:crypto";

import { ApiError, type KV, type PublicUser } from "./social.ts";

export const DAILY_AI_LIMIT = 150;

export type GenerateRequest = { systemInstruction: string; contents: unknown[]; tools: unknown[] };
export type Generate = (request: GenerateRequest) => Promise<unknown>;

export class Assistant {
  private readonly kv: KV;
  private readonly generate: Generate;

  constructor(kv: KV, generate: Generate) {
    this.kv = kv;
    this.generate = generate;
  }

  async run(me: PublicUser, body: Record<string, unknown>) {
    const contents = Array.isArray(body.contents) ? body.contents : null;
    const tools = Array.isArray(body.tools) ? body.tools : [];
    const systemInstruction = typeof body.systemInstruction === "string" ? body.systemInstruction.slice(0, 8000) : "";
    if (!contents?.length) throw new ApiError("Send the conversation to continue.");
    if (contents.length > 80 || tools.length > 40) throw new ApiError("This conversation is too long. Start a new chat.", 413);

    // Daily allowance: one append-only record per request (no shared counter to overwrite).
    const day = new Date().toISOString().slice(0, 10);
    const prefix = `aiuse/${me.id}/${day}/`;
    const used = (await this.kv.list({ prefix })).blobs.length;
    if (used >= DAILY_AI_LIMIT) throw new ApiError(`You've used today's ${DAILY_AI_LIMIT} free assistant requests. They reset tomorrow, or add your own free Gemini key in Settings.`, 429);
    await this.kv.setJSON(`${prefix}${Date.now()}-${randomBytes(3).toString("hex")}`, 1);

    const content = await this.generate({ systemInstruction, contents, tools });
    return { content, remainingToday: DAILY_AI_LIMIT - used - 1 };
  }
}
