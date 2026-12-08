// Local stand-in for Netlify: serves dist/ and runs the same /api code against an in-memory store.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { Assistant } from "./ai.ts";
import { Classes } from "./classes.ts";
import { Rooms } from "./rooms.ts";
import { handleApi } from "./router.ts";
import { MemoryKV, Social } from "./social.ts";
import { UnipaSyncService } from "./unipaSync.ts";

// Local test doubles: in-memory storage, fake video titles, and a fake AI that forwards to FAKE_AI_URL if set.
const kv = new MemoryKV();
const services = {
  social: new Social(kv),
  classes: new Classes(kv),
  // FAKE_UNIPA_ORIGIN lets local tests point the sync at a fake UNIPA on http://127.0.0.1.
  unipa: new UnipaSyncService(kv, process.env.FAKE_UNIPA_ORIGIN ? (input: string, init?: RequestInit) => fetch(input.replace(/^https:\/\/unipa\.test\.ac\.jp/, process.env.FAKE_UNIPA_ORIGIN as string), init) : fetch),
  rooms: new Rooms(kv, async (videoId: string) => (videoId === "xxxxxxxxxxx" ? null : `Lo-fi study mix ${videoId}`)),
  assistant: new Assistant(kv, async (request) => {
    const response = await fetch(process.env.FAKE_AI_URL || "http://127.0.0.1:8899/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request) });
    return response.json();
  }),
};
const dist = path.resolve(import.meta.dirname, "../dist");
const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json", ".json": "application/json" };
const port = Number(process.env.PORT || 8888);

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
  if (url.pathname.startsWith("/api/")) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const request = new Request(url, { method: req.method, headers: req.headers as Record<string, string>, body: ["GET", "HEAD"].includes(req.method ?? "GET") ? undefined : Buffer.concat(chunks) });
    const response = await handleApi(request, services);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
    return;
  }
  const file = path.join(dist, url.pathname === "/" ? "index.html" : url.pathname);
  try {
    const content = await readFile(file.startsWith(dist) ? file : path.join(dist, "index.html"));
    res.writeHead(200, { "Content-Type": types[path.extname(file)] ?? "application/octet-stream" });
    res.end(content);
  } catch {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(await readFile(path.join(dist, "index.html")));
  }
}).listen(port, () => console.log(`StudyOS pocket on http://localhost:${port}`));
