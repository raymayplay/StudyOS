// "Send to StudyOS" one-tap button for YGU UNIPA (a Safari bookmark that runs a small script).
// It runs only when the student taps it on a UNIPA page they're already logged in to. It reads the
// page they can already see and copies it for StudyOS. It never sends, submits, or changes anything
// in UNIPA, and never sees their password.

export const UNIPA_MARKER = "STUDYOS-UNIPA v1";
const MAX_CHARS = 300_000;

/** The script the bookmark runs. Kept dependency-free and self-contained (it is serialized with toString). */
function sendToStudyOS(marker: string, maxChars: number, appUrl: string) {
  const existing = document.getElementById("studyos-unipa-panel");
  if (existing) existing.remove();

  const SECTION = /時間割|履修|課題|レポート|お知らせ|掲示|連絡|成績|出欠|出席|シラバス|授業資料|教材|資料|試験|テスト|スケジュール|カレンダー|休講|補講|timetable|course|class|assignment|report|notice|announcement|grade|attendance|syllabus|material|schedule|calendar|exam/i;
  const NEVER = /logout|log out|log off|sign ?out|ログアウト|ログオフ|終了|削除|delete|取消|キャンセル|cancel|submit|登録する|提出する/i;
  const FILE = /\.(pdf|docx?|pptx?|xlsx?|zip|txt|csv)(\?|#|$)/i;
  const MAX_PAGES = 25;
  const PER_PAGE = 20000;

  const clean = (text: string) => text.replace(/[ \t\u00a0]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();

  // Tables (one row per line, cells tab-separated, lines inside a cell joined with " | ") plus page text.
  const extract = (doc: Document) => {
    doc.querySelectorAll("br").forEach((br) => br.replaceWith(" | "));
    doc.querySelectorAll("script, style, noscript").forEach((node) => node.remove());
    const tables: string[] = [];
    doc.querySelectorAll("table").forEach((table) => {
      if (table.querySelector("table")) return; // layout table: its inner tables are read on their own
      const rows = Array.from(table.rows)
        .map((row) => Array.from(row.cells).map((cell) => (cell.textContent || "").replace(/\s*\n\s*/g, " | ").replace(/\s+/g, " ").replace(/(\s*\|\s*)+/g, " | ").replace(/^\s*\|\s*|\s*\|\s*$/g, "").trim()).join("\t"))
        .filter((row) => row.replace(/\t/g, "").trim());
      if (rows.length) tables.push(rows.join("\n"));
    });
    return { tables: tables.join("\n\n"), text: clean(doc.body?.textContent || "") };
  };

  const section = (title: string, path: string, page: { tables: string; text: string }) =>
    `\n\n=== Page: ${title} (${path}) ===\n### Tables\n${page.tables}\n\n### Page text\n${page.text}`.slice(0, PER_PAGE);

  // Read this page (and its frames) from the live DOM copy.
  const docs: Document[] = [document];
  document.querySelectorAll("iframe, frame").forEach((frame) => {
    try {
      const inner = (frame as HTMLIFrameElement).contentDocument;
      if (inner) docs.push(inner);
    } catch {
      // Cross-site frame: skip.
    }
  });
  const here = docs.map((doc) => extract(new DOMParser().parseFromString(doc.documentElement.outerHTML, "text/html")));
  const thisPage = { tables: here.map((page) => page.tables).filter(Boolean).join("\n\n"), text: here.map((page) => page.text).join("\n") };
  const tableCount = thisPage.tables ? thisPage.tables.split("\n\n").length : 0;

  // Menu links to other UNIPA sections, and downloadable files.
  const links = new Map<string, string>();
  const files = new Map<string, string>();
  for (const doc of docs) {
    doc.querySelectorAll("a[href]").forEach((anchor) => {
      const label = clean(anchor.textContent || anchor.getAttribute("title") || "");
      const raw = anchor.getAttribute("href") || "";
      if (!raw || raw.startsWith("#") || /^javascript:/i.test(raw) || NEVER.test(label) || NEVER.test(raw)) return;
      let url: URL;
      try {
        url = new URL(raw, doc.baseURI);
      } catch {
        return;
      }
      if (url.origin !== location.origin) return;
      if (FILE.test(url.pathname)) files.set(url.href, label || url.pathname.split("/").pop() || "file");
      else if (SECTION.test(label) && url.href.split("#")[0] !== location.href.split("#")[0]) links.set(url.href.split("#")[0], label);
    });
  }

  const header = (pages: number) => `${marker}\nSource: ${location.hostname}\nPages: ${pages}\nCopied: ${new Date().toISOString()}`;
  const fileList = () => (files.size ? `\n\n=== Files found ===\n${Array.from(files, ([href, name]) => `${name}\t${href}`).join("\n")}` : "");

  const host = document.createElement("div");
  host.id = "studyos-unipa-panel";
  host.style.cssText = "position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483647;";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `<style>
    .c{font:15px -apple-system,system-ui,sans-serif;background:#111526;color:#f3f4f6;border-radius:18px;padding:16px;box-shadow:0 12px 40px rgba(0,0,0,.35);max-width:460px;margin:0 auto}
    b{font-size:16px}p{margin:6px 0 12px;color:#c7cbe0;line-height:1.4}
    .r{display:flex;gap:8px;flex-wrap:wrap}button{font:600 15px -apple-system,system-ui,sans-serif;border:0;border-radius:12px;padding:12px 14px;cursor:pointer}
    #all{flex:1 1 100%;background:#a78bfa;color:#05070f}#go{flex:1;background:#2a3050;color:#f3f4f6}#x{background:#1f2440;color:#c7cbe0}
    button:disabled{opacity:.5}
  </style><div class="c"><b>📚 Send to StudyOS</b><p id="m">This page: ${tableCount} table${tableCount === 1 ? "" : "s"}. ${links.size ? `Found ${links.size} more UNIPA section${links.size === 1 ? "" : "s"} to read.` : ""} Nothing in UNIPA is changed.</p><div class="r">${links.size ? '<button id="all">Copy all of UNIPA</button>' : ""}<button id="go">Copy this page</button><button id="x" aria-label="Close">✕</button></div></div>`;
  document.body.appendChild(host);

  const message = shadow.getElementById("m")!;
  shadow.getElementById("x")!.addEventListener("click", () => host.remove());

  const finish = async (payload: string, button: HTMLButtonElement) => {
    let copied = false;
    try {
      await navigator.clipboard.writeText(payload.slice(0, maxChars));
      copied = true;
    } catch {
      const area = document.createElement("textarea");
      area.value = payload.slice(0, maxChars);
      area.style.cssText = "position:fixed;opacity:0";
      document.body.appendChild(area);
      area.select();
      copied = document.execCommand("copy");
      area.remove();
    }
    if (!copied) {
      // Safari needs a fresh tap after a long read: let the student tap once more to copy.
      message.textContent = "Ready. Tap Copy to put it on your clipboard.";
      button.disabled = false;
      button.textContent = "Copy";
      button.onclick = () => void finish(payload, button);
      return;
    }
    message.textContent = "Copied! Open the StudyOS app → Assistant → tap “Import from UNIPA”.";
    button.disabled = false;
    button.textContent = "Open StudyOS";
    button.onclick = () => { location.href = `${appUrl}/?unipa=1`; };
  };

  const go = shadow.getElementById("go") as HTMLButtonElement;
  go.addEventListener("click", () => void finish(header(1) + section(document.title, location.pathname, thisPage) + fileList(), go), { once: true });

  const all = shadow.getElementById("all") as HTMLButtonElement | null;
  all?.addEventListener("click", async () => {
    all.disabled = true;
    go.disabled = true;
    const parts = [section(document.title, location.pathname, thisPage)];
    const targets = Array.from(links).slice(0, MAX_PAGES);
    let read = 1;
    for (const [index, [href, label]] of targets.entries()) {
      message.textContent = `Reading ${index + 1} of ${targets.length}: ${label}…`;
      try {
        // Same-site GET with the student's own session, like opening the page themselves.
        const response = await fetch(href, { credentials: "include" });
        if (!response.ok || !/html/i.test(response.headers.get("content-type") || "")) continue;
        const doc = new DOMParser().parseFromString(await response.text(), "text/html");
        doc.querySelectorAll("a[href]").forEach((anchor) => {
          try {
            const url = new URL(anchor.getAttribute("href") || "", href);
            if (url.origin === location.origin && FILE.test(url.pathname)) files.set(url.href, clean(anchor.textContent || "") || url.pathname.split("/").pop() || "file");
          } catch {
            // Ignore malformed links.
          }
        });
        parts.push(section(doc.title || label, new URL(href).pathname, extract(doc)));
        read += 1;
      } catch {
        // Unreachable section: skip it.
      }
    }
    message.textContent = `Read ${read} page${read === 1 ? "" : "s"}${files.size ? ` and found ${files.size} file${files.size === 1 ? "" : "s"}` : ""}.`;
    await finish(header(read) + parts.join("") + fileList(), all);
  }, { once: true });
}

/** Bookmark address the student saves in Safari. */
export function unipaBookmarklet(appUrl = window.location.origin) {
  const source = `(${sendToStudyOS.toString()})(${JSON.stringify(UNIPA_MARKER)},${MAX_CHARS},${JSON.stringify(appUrl)})`;
  return `javascript:${encodeURIComponent(source)}`;
}

export function isUnipaPayload(text: string) {
  return text.trimStart().startsWith(UNIPA_MARKER);
}
