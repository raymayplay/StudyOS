// StudyOS API: accounts, friends, chat, study rooms (Netlify Blobs) and the assistant (Netlify AI Gateway).
// Everything here is included in Netlify's free plan; students never need an API key.
import { GoogleGenAI } from "@google/genai";
import { getStore } from "@netlify/blobs";
import type { Config } from "@netlify/functions";

import { Assistant, type GenerateRequest } from "../../server/ai.ts";
import { Classes } from "../../server/classes.ts";
import { Rooms, youtubeTitle } from "../../server/rooms.ts";
import { handleApi } from "../../server/router.ts";
import { ApiError, Social } from "../../server/social.ts";
import { UnipaSyncService } from "../../server/unipaSync.ts";

async function generate({ systemInstruction, contents, tools }: GenerateRequest) {
  // AI Gateway injects GEMINI_API_KEY and GOOGLE_GEMINI_BASE_URL after the first production deploy.
  if (!process.env.GEMINI_API_KEY) throw new ApiError("The assistant isn't switched on for this app yet. Try again in a few minutes.", 503);
  const ai = new GoogleGenAI({});
  try {
    const result = await ai.models.generateContent({
      model: process.env.STUDYOS_AI_MODEL || "gemini-3.8-flash",
      contents: contents as never,
      config: { systemInstruction, tools: tools as never, temperature: 0.2 },
    });
    return result.candidates?.[0]?.content ?? { role: "model", parts: [] };
  } catch (error) {
    console.error("AI Gateway error", error);
    const message = error instanceof Error ? error.message : "";
    if (/429|quota|rate/i.test(message)) throw new ApiError("The assistant is busy right now. Wait a minute and try again.", 429);
    throw new ApiError("The assistant couldn't answer just now. Try again.", 502);
  }
}

export default async (req: Request) => {
  // Strong consistency so new messages, songs, and timer changes show up on the very next check.
  const store = getStore({ name: "studyos-social", consistency: "strong" });
  return handleApi(req, { social: new Social(store), rooms: new Rooms(store, youtubeTitle), assistant: new Assistant(store, generate), classes: new Classes(store), unipa: new UnipaSyncService(store) });
};

export const config: Config = { path: "/api/*" };
