// "StudyOS logs in for you": signs in to the student's UNIPA with the ID and password they send,
// reads their pages (GET only), and returns them in the same format as the Send to StudyOS button.
//
// Safety rules:
// - The password is used for this one request only. It is never stored, logged, or returned.
// - The only form ever submitted is UNIPA's login form. Every other request is a plain GET.
// - Links that look like logout, delete, cancel, submit, or register are never followed.
// - Only https addresses on Japanese university domains (*.ac.jp) are allowed.
import { ApiError, type KV } from "./social.ts";

export const UNIPA_MARKER = "STUDYOS-UNIPA v1";

export type UnipaLogin = { url: string; userId: string; password: string };
export type UnipaSyncResult = { text: string; pages: number; files: number; source: string };
type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const SECTION = /時間割|履修|課題|レポート|お知らせ|掲示|連絡|成績|出欠|出席|シラバス|授業資料|教材|資料|試験|テスト|スケジュール|カレンダー|休講|補講|timetable|course|class|assignment|report|notice|announcement|grade|attendance|syllabus|material|schedule|calendar|exam/i;
const NEVER = /logout|log out|log off|sign ?out|ログアウト|ログオフ|終了|削除|delete|取消|キャンセル|cancel|submit|登録する|提出する|password|パスワード/i;
const FILE = /\.(pdf|docx?|pptx?|xlsx?|zip|txt|csv)(\?|#|$)/i;
const SSO = /login\.microsoftonline\.com|login\.live\.com|okta\.com|accounts\.google\.com|\/idp\/|shibboleth|saml/i;
const MAX_PAGES = 20;
const PER_PAGE = 20_000;
const MAX_CHARS = 300_000;
const REQUEST_TIMEOUT = 8_000;
const TOTAL_BUDGET = 22_000;
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

/** Only https on a Japanese university domain; never an IP address, port, or credentials in the URL. */
export function checkUnipaUrl(raw: string) {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new ApiError("Enter your UNIPA address, for example https://unipa.example.ac.jp/uprx/");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) throw new ApiError("The UNIPA address must start with https:// and have no port.");
  if (!/^[a-z0-9.-]+\.ac\.jp$/i.test(url.hostname)) throw new ApiError("That doesn't look like a university address (it should end in .ac.jp).");
  return url;
}

// ---------- Tiny HTML helpers (no DOM on the server) ----------

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };
export function decode(text: string) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const value = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(value) ? String.fromCodePoint(value) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

const attr = (tag: string, name: string) => {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return match ? decode(match[1] ?? match[2] ?? match[3] ?? "") : null;
};

const stripTags = (html: string) => decode(html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|tr|h\d|dt|dd)>/gi, "\n").replace(/<[^>]+>/g, " "));
const clean = (text: string) => text.replace(/[ \t ]+/g, " ").replace(/\n\s*\n+/g, "\n").replace(/^ +| +$/gm, "").trim();
const withoutScripts = (html: string) => html.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, "");

/** Innermost tables as tab-separated rows (lines inside a cell joined with " | "), plus the page text. */
export function extractPage(html: string) {
  const body = withoutScripts(html);
  const title = clean(stripTags(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(body)?.[1] ?? ""));
  const tables: string[] = [];
  for (const match of body.matchAll(/<table\b[^>]*>((?:(?!<table\b)[\s\S])*?)<\/table>/gi)) {
    const rows = Array.from(match[1].matchAll(/<tr\b[^>]*>([\s\S]*?)(?=<tr\b|<\/tbody>|<\/thead>|$)/gi), (row) =>
      Array.from(row[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)(?=<t[hd]\b|<\/tr>|$)/gi), (cell) => clean(stripTags(cell[1])).split("\n").map((line) => line.trim()).filter(Boolean).join(" | ")).join("\t"))
      .filter((row) => row.replace(/\t/g, "").trim());
    if (rows.length) tables.push(rows.join("\n"));
  }
  return { title, tables: tables.join("\n\n"), text: clean(stripTags(body.replace(/<head\b[\s\S]*?<\/head>/i, ""))) };
}

type Link = { url: URL; label: string };
export function findLinks(html: string, base: URL) {
  const links: Link[] = [];
  for (const match of withoutScripts(html).matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = attr(`<a ${match[1]}>`, "href");
    if (!href || /^(javascript|mailto|tel):|^#/i.test(href.trim())) continue;
    try {
      const url = new URL(href, base);
      url.hash = "";
      links.push({ url, label: clean(stripTags(match[2])) || clean(attr(`<a ${match[1]}>`, "title") ?? "") });
    } catch {
      // Malformed link: skip.
    }
  }
  return links;
}

type Field = { name: string; value: string; type: string };
type LoginForm = { action: URL; method: string; fields: Field[]; userField: string; passwordField: string; button?: Field };

/** The form that has a password box, with all its fields (so hidden JSF/PrimeFaces state is kept). */
export function findLoginForm(html: string, base: URL): LoginForm | null {
  for (const form of withoutScripts(html).matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const inner = form[2];
    if (!/<input\b[^>]*type\s*=\s*["']?password/i.test(inner)) continue;
    const fields: Field[] = [];
    const buttons: Field[] = [];
    for (const input of inner.matchAll(/<(input|button)\b([^>]*)>/gi)) {
      const tag = `<x ${input[2]}>`;
      const name = attr(tag, "name");
      if (!name) continue;
      const type = (attr(tag, "type") ?? (input[1].toLowerCase() === "button" ? "submit" : "text")).toLowerCase();
      const value = attr(tag, "value") ?? "";
      if (type === "submit" || type === "image") buttons.push({ name, value, type });
      else if ((type === "checkbox" || type === "radio") && !/\schecked\b/i.test(tag)) continue;
      else if (type !== "file" && type !== "reset" && type !== "button") fields.push({ name, value, type });
    }
    for (const select of inner.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/gi)) {
      const name = attr(`<x ${select[1]}>`, "name");
      if (!name) continue;
      const options = Array.from(select[2].matchAll(/<option\b([^>]*)>([\s\S]*?)(?=<option\b|$)/gi));
      const chosen = options.find((option) => /\sselected\b/i.test(option[1])) ?? options[0];
      if (chosen) fields.push({ name, value: attr(`<x ${chosen[1]}>`, "value") ?? clean(stripTags(chosen[2])), type: "select" });
    }
    const password = fields.find((field) => field.type === "password");
    if (!password) continue;
    const textish = fields.filter((field) => ["text", "email", "tel", "number", ""].includes(field.type));
    const user = textish.find((field) => /user|login|account|id|mail/i.test(field.name)) ?? textish[0];
    if (!user) continue;
    const action = new URL(attr(`<form ${form[1]}>`, "action") || base.href, base);
    const button = buttons.find((item) => /login|signin|ログイン/i.test(`${item.name} ${item.value}`)) ?? buttons[0];
    return { action, method: (attr(`<form ${form[1]}>`, "method") ?? "post").toLowerCase(), fields, userField: user.name, passwordField: password.name, button };
  }
  return null;
}

// ---------- Session with cookies ----------

class Session {
  private cookies = new Map<string, string>();
  private readonly deadline = Date.now() + TOTAL_BUDGET;
  private readonly fetcher: Fetch;
  private readonly origin: string;
  constructor(fetcher: Fetch, origin: string) {
    this.fetcher = fetcher;
    this.origin = origin;
  }

  timeLeft() {
    return this.deadline - Date.now();
  }

  private remember(response: Response) {
    const headers = response.headers as Headers & { getSetCookie?: () => string[] };
    const list = headers.getSetCookie?.() ?? (response.headers.get("set-cookie") ? [response.headers.get("set-cookie") as string] : []);
    for (const line of list) {
      const [pair] = line.split(";");
      const at = pair.indexOf("=");
      if (at > 0) this.cookies.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim());
    }
  }

  /** Follows redirects by hand so cookies set along the way are kept. Refuses to leave the UNIPA site. */
  async request(start: URL, init: { method?: string; body?: string; referer?: string } = {}) {
    let url = start;
    let method = init.method ?? "GET";
    let body = init.body;
    for (let hop = 0; hop < 8; hop += 1) {
      if (url.origin !== this.origin) {
        if (SSO.test(url.href)) throw new ApiError("Your UNIPA uses a Microsoft or school single sign-on page (often with a 2-step code), so StudyOS can't sign in for you. Use the Send to StudyOS button instead.", 422);
        throw new ApiError("UNIPA sent the sign-in to a different website, so StudyOS stopped. Use the Send to StudyOS button instead.", 422);
      }
      if (this.timeLeft() < 1_000) throw new ApiError("UNIPA is answering too slowly. Try again later.", 504);
      const headers: Record<string, string> = { "User-Agent": UA, Accept: "text/html,application/xhtml+xml,*/*;q=0.8", "Accept-Language": "ja,en;q=0.8" };
      if (this.cookies.size) headers.Cookie = Array.from(this.cookies, ([key, value]) => `${key}=${value}`).join("; ");
      if (body !== undefined) headers["Content-Type"] = "application/x-www-form-urlencoded";
      if (init.referer) headers.Referer = init.referer;
      let response: Response;
      try {
        response = await this.fetcher(url.href, { method, body, headers, redirect: "manual", signal: AbortSignal.timeout(Math.min(REQUEST_TIMEOUT, this.timeLeft())) });
      } catch {
        throw new ApiError("StudyOS couldn't reach UNIPA. Check the address, or try again later (UNIPA may be closed for maintenance).", 502);
      }
      this.remember(response);
      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        url = new URL(location, url);
        if (response.status !== 307 && response.status !== 308) {
          method = "GET";
          body = undefined;
        }
        continue;
      }
      const type = response.headers.get("content-type") ?? "";
      const html = /html|xml/i.test(type) || !type ? await response.text() : "";
      return { url, status: response.status, html };
    }
    throw new ApiError("UNIPA kept redirecting. Try again later.", 502);
  }
}

// ---------- Sync ----------

export async function syncUnipa(login: UnipaLogin, fetcher: Fetch = fetch): Promise<UnipaSyncResult> {
  const start = checkUnipaUrl(login.url);
  const userId = login.userId.trim();
  if (!userId || !login.password) throw new ApiError("Enter your UNIPA ID and password.");
  if (userId.length > 100 || login.password.length > 200) throw new ApiError("That ID or password is too long.");

  const session = new Session(fetcher, start.origin);
  const first = await session.request(start);
  const form = findLoginForm(first.html, first.url);
  if (!form) throw new ApiError("StudyOS couldn't find UNIPA's sign-in boxes at that address. Open UNIPA in Safari and copy the address of the page where you type your ID and password.", 422);

  const params = new URLSearchParams();
  for (const field of form.fields) params.append(field.name, field.name === form.userField ? userId : field.name === form.passwordField ? login.password : field.value);
  if (form.button) params.append(form.button.name, form.button.value);
  const home = form.method === "get"
    ? await session.request(new URL(`${form.action.pathname}?${params}`, form.action), { referer: first.url.href })
    : await session.request(form.action, { method: "POST", body: params.toString(), referer: first.url.href });

  if (findLoginForm(home.html, home.url)) {
    const message = clean(stripTags(/<(?:span|div|li|p)\b[^>]*class\s*=\s*["'][^"']*(?:error|message|ui-messages)[^"']*["'][^>]*>([\s\S]*?)<\/(?:span|div|li|p)>/i.exec(withoutScripts(home.html))?.[1] ?? "")).slice(0, 200);
    throw new ApiError(`UNIPA didn't accept that ID and password.${message ? ` UNIPA said: "${message}"` : ""}`, 422);
  }

  // Read the home page, then the section pages it links to (same site, GET only, never logout etc.).
  const pages: string[] = [];
  const files = new Map<string, string>();
  const seen = new Set<string>([home.url.href]);
  const section = (title: string, path: string, page: { tables: string; text: string }) =>
    `\n\n=== Page: ${title} (${path}) ===\n### Tables\n${page.tables}\n\n### Page text\n${page.text}`.slice(0, PER_PAGE);

  const collect = (html: string, base: URL) => {
    const next: URL[] = [];
    for (const link of findLinks(html, base)) {
      if (link.url.origin !== start.origin || NEVER.test(`${link.label} ${link.url.href}`)) continue;
      if (FILE.test(link.url.pathname)) {
        files.set(link.url.href, link.label || link.url.pathname.split("/").pop() || "file");
        continue;
      }
      if (SECTION.test(`${link.label} ${link.url.pathname}`) && !seen.has(link.url.href)) {
        seen.add(link.url.href);
        next.push(link.url);
      }
    }
    return next;
  };

  const homePage = extractPage(home.html);
  pages.push(section(homePage.title || "UNIPA home", home.url.pathname, homePage));
  let queue = collect(home.html, home.url);
  while (queue.length && pages.length < MAX_PAGES && session.timeLeft() > 3_000) {
    const batch = queue.splice(0, Math.min(4, MAX_PAGES - pages.length));
    const results = await Promise.allSettled(batch.map((url) => session.request(url, { referer: home.url.href })));
    for (const result of results) {
      if (result.status !== "fulfilled" || result.value.status >= 400 || !result.value.html || findLoginForm(result.value.html, result.value.url)) continue;
      const page = extractPage(result.value.html);
      pages.push(section(page.title || "UNIPA page", result.value.url.pathname, page));
      queue.push(...collect(result.value.html, result.value.url));
    }
  }

  const header = `${UNIPA_MARKER}\nSource: ${start.hostname} (StudyOS signed in for you)\nPages: ${pages.length}\nCopied: ${new Date().toISOString()}`;
  const fileList = files.size ? `\n\n=== Files found ===\n${Array.from(files, ([href, name]) => `${name}\t${href}`).join("\n")}` : "";
  return { text: (header + pages.join("") + fileList).slice(0, MAX_CHARS), pages: pages.length, files: files.size, source: start.hostname };
}

export const DAILY_SYNC_LIMIT = 30;

/** Per-person daily cap so StudyOS never hammers UNIPA. Only the count is stored, never the login. */
export class UnipaSyncService {
  private readonly kv: KV;
  private readonly fetcher: Fetch;
  constructor(kv: KV, fetcher: Fetch = fetch) {
    this.kv = kv;
    this.fetcher = fetcher;
  }

  async sync(me: { id: string }, login: UnipaLogin) {
    const day = new Date().toISOString().slice(0, 10);
    const prefix = `unipasync/${me.id}/${day}/`;
    const used = (await this.kv.list({ prefix })).blobs.length;
    if (used >= DAILY_SYNC_LIMIT) throw new ApiError(`You've synced UNIPA ${DAILY_SYNC_LIMIT} times today. Try again tomorrow.`, 429);
    await this.kv.setJSON(`${prefix}${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, { at: new Date().toISOString() });
    return syncUnipa(login, this.fetcher);
  }
}
