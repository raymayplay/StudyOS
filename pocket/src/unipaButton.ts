// "Send to StudyOS" one-tap button for YGU UNIPA (a Safari bookmark that runs a small script).
// It runs only when the student taps it on a UNIPA page they're already logged in to. It reads the
// page they can already see and copies it for StudyOS. It never sends, submits, or changes anything
// in UNIPA, and never sees their password.

export const UNIPA_MARKER = "STUDYOS-UNIPA v1";
const MAX_CHARS = 90_000;

/** The script the bookmark runs. Kept dependency-free and self-contained. */
function sendToStudyOS(marker: string, maxChars: number, appUrl: string) {
  const existing = document.getElementById("studyos-unipa-panel");
  if (existing) existing.remove();

  // UNIPA pages may use frames; read every frame we're allowed to.
  const docs: Document[] = [document];
  document.querySelectorAll("iframe, frame").forEach((frame) => {
    try {
      const inner = (frame as HTMLIFrameElement).contentDocument;
      if (inner) docs.push(inner);
    } catch {
      // Cross-site frame: skip.
    }
  });

  const tables: string[] = [];
  const texts: string[] = [];
  for (const doc of docs) {
    doc.querySelectorAll("table").forEach((table) => {
      const rows = Array.from(table.rows)
        .map((row) => Array.from(row.cells).map((cell) => ((cell as HTMLElement).innerText || cell.textContent || "").replace(/\s*\n\s*/g, " | ").trim()).join("\t"))
        .filter((row) => row.replace(/\t/g, "").trim());
      if (rows.length) tables.push(rows.join("\n"));
    });
    const body = doc.body as HTMLElement | null;
    if (body) texts.push((body.innerText || body.textContent || "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim());
  }

  const payload = `${marker}\nPage: ${document.title}\nCopied: ${new Date().toISOString()}\n\n### Tables\n${tables.join("\n\n")}\n\n### Page text\n${texts.join("\n\n")}`.slice(0, maxChars);

  const host = document.createElement("div");
  host.id = "studyos-unipa-panel";
  host.style.cssText = "position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483647;";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `<style>
    .c{font:15px -apple-system,system-ui,sans-serif;background:#111526;color:#f3f4f6;border-radius:18px;padding:16px;box-shadow:0 12px 40px rgba(0,0,0,.35);max-width:460px;margin:0 auto}
    b{font-size:16px}p{margin:6px 0 12px;color:#c7cbe0;line-height:1.4}
    .r{display:flex;gap:8px}button{font:600 15px -apple-system,system-ui,sans-serif;border:0;border-radius:12px;padding:12px 14px;cursor:pointer}
    #go{flex:1;background:#a78bfa;color:#05070f}#x{background:#1f2440;color:#c7cbe0}
  </style><div class="c"><b>📚 Send to StudyOS</b><p id="m">Found ${tables.length} table${tables.length === 1 ? "" : "s"} on this page. Tap to copy it for StudyOS. Nothing in UNIPA is changed.</p><div class="r"><button id="go">Copy for StudyOS</button><button id="x" aria-label="Close">✕</button></div></div>`;
  document.body.appendChild(host);

  const message = shadow.getElementById("m")!;
  const go = shadow.getElementById("go") as HTMLButtonElement;
  shadow.getElementById("x")!.addEventListener("click", () => host.remove());
  go.addEventListener("click", async () => {
    let copied = false;
    try {
      await navigator.clipboard.writeText(payload);
      copied = true;
    } catch {
      // Older Safari: fall back to a hidden text area.
      const area = document.createElement("textarea");
      area.value = payload;
      area.style.cssText = "position:fixed;opacity:0";
      document.body.appendChild(area);
      area.select();
      copied = document.execCommand("copy");
      area.remove();
    }
    if (!copied) {
      message.textContent = "Couldn't copy automatically. Please try again.";
      return;
    }
    message.textContent = "Copied! Open the StudyOS app → Assistant → tap “Import from UNIPA”.";
    go.textContent = "Open StudyOS";
    go.onclick = () => { location.href = `${appUrl}/?unipa=1`; };
  });
}

/** Bookmark address the student saves in Safari. */
export function unipaBookmarklet(appUrl = window.location.origin) {
  const source = `(${sendToStudyOS.toString()})(${JSON.stringify(UNIPA_MARKER)},${MAX_CHARS},${JSON.stringify(appUrl)})`;
  return `javascript:${encodeURIComponent(source)}`;
}

export function isUnipaPayload(text: string) {
  return text.trimStart().startsWith(UNIPA_MARKER);
}
