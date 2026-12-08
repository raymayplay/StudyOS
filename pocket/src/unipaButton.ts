// "Send to StudyOS" one-tap button for YGU UNIPA (a Safari bookmark that runs a small script).
// It runs only when the student taps it on a UNIPA page they're already logged in to. It reads the
// page they can already see and copies it for StudyOS. It never sends, submits, or changes anything
// in UNIPA, and never sees their password.

export const UNIPA_MARKER = "STUDYOS-UNIPA v1";
/** Attendance taken on a UNIPA roster page: names, numbers, and statuses only (never photos). */
export const ATTENDANCE_MARKER = "STUDYOS-ATTENDANCE v1";
const MAX_CHARS = 300_000;

/** The script the bookmark runs. Kept dependency-free and self-contained (it is serialized with toString). */
function sendToStudyOS(marker: string, maxChars: number, appUrl: string, attendanceMarker: string) {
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

  // ----- Professor: a UNIPA class roster with student photos (履修者一覧 / 学生情報) -----
  // Photos are shown straight from UNIPA in this browser tab; they are never copied or uploaded.
  type RosterStudent = { name: string; studentNo: string; photo: string; row: Element; status?: "present" | "absent" | "late" };
  const STUDENT_NO = /\b[A-Z]?\d{6,10}\b/;
  const roster: RosterStudent[] = [];
  for (const doc of docs) {
    doc.querySelectorAll("tr, li").forEach((row) => {
      if (row.querySelector("tr, li")) return;
      const image = Array.from(row.querySelectorAll("img")).find((img) => {
        const box = img.getBoundingClientRect();
        return Math.max(box.width, img.width || 0) >= 32 && Math.max(box.height, img.height || 0) >= 32;
      });
      if (!image) return;
      const cells = Array.from(row.querySelectorAll("td, th, span, div, p, a")).map((cell) => clean(cell.textContent || "")).filter(Boolean);
      const text = clean(row.textContent || "");
      const studentNo = STUDENT_NO.exec(text)?.[0] ?? "";
      const name = cells.find((cell) => cell.length >= 2 && cell.length <= 40 && !STUDENT_NO.test(cell) && !/^[\d\s:/.-]+$/.test(cell) && !/出席|欠席|遅刻|present|absent|late|写真|photo/i.test(cell)) ?? "";
      if (!name) return;
      roster.push({ name, studentNo, photo: image.currentSrc || image.src, row });
    });
  }

  // Ticks UNIPA's own attendance controls in a student's row. Never presses UNIPA's save/submit button.
  const fillRow = (student: RosterStudent) => {
    const want = { present: /出席|^出$|present|attend|○|〇/i, absent: /欠席|^欠$|absent|×|✕/i, late: /遅刻|^遅$|late/i }[student.status!];
    const labelOf = (input: Element) => clean(((input as HTMLInputElement).labels?.[0]?.textContent || "") + " " + ((input as HTMLInputElement).value || "") + " " + (input.getAttribute("title") || "") + " " + (input.parentElement?.textContent || ""));
    let changed = false;
    student.row.querySelectorAll("input[type=radio]").forEach((input) => {
      const radio = input as HTMLInputElement;
      if (!changed && want.test(labelOf(radio))) {
        radio.click();
        radio.checked = true;
        radio.dispatchEvent(new Event("change", { bubbles: true }));
        changed = true;
      }
    });
    student.row.querySelectorAll("select").forEach((element) => {
      const select = element as HTMLSelectElement;
      const option = Array.from(select.options).find((item) => want.test(`${item.text} ${item.value}`));
      if (!changed && option) {
        select.value = option.value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
        changed = true;
      }
    });
    const boxes = student.row.querySelectorAll("input[type=checkbox]");
    if (!changed && boxes.length === 1) {
      // A single checkbox usually means "absent" (欠席) or "present" (出席) depending on its label.
      const box = boxes[0] as HTMLInputElement;
      const meansAbsent = /欠席|absent/i.test(labelOf(box));
      const shouldCheck = meansAbsent ? student.status === "absent" : student.status !== "absent";
      if (box.checked !== shouldCheck) box.click();
      changed = true;
    }
    if (changed) (student.row as HTMLElement).style.outline = "3px solid #a78bfa";
    return changed;
  };

  const attendanceDeck = () => {
    host.remove();
    const deckHost = document.createElement("div");
    deckHost.id = "studyos-unipa-panel";
    deckHost.style.cssText = "position:fixed;inset:0;z-index:2147483647;";
    const root = deckHost.attachShadow({ mode: "open" });
    root.innerHTML = `<style>
      .w{position:fixed;inset:0;background:rgba(5,7,15,.92);font:15px -apple-system,system-ui,sans-serif;color:#f3f4f6;display:flex;flex-direction:column;align-items:center;padding:16px;box-sizing:border-box}
      .top{width:100%;max-width:420px;display:flex;justify-content:space-between;align-items:center}
      .card{margin-top:14px;width:100%;max-width:360px;flex:1;max-height:540px;background:#111526;border-radius:24px;overflow:hidden;touch-action:none;user-select:none;position:relative;box-shadow:0 20px 50px rgba(0,0,0,.5);transition:transform .2s}
      .card img{width:100%;height:72%;object-fit:cover;background:#1f2440;display:block;pointer-events:none}
      .who{padding:14px}.who b{font-size:22px;display:block}.who span{color:#9ca3af}
      .tag{position:absolute;top:16px;left:16px;border:4px solid;border-radius:12px;padding:2px 10px;font-weight:900;font-size:22px;text-transform:uppercase;display:none}
      .btns{display:flex;gap:16px;margin:16px 0 4px}button{border:0;border-radius:999px;cursor:pointer;font:600 15px -apple-system,system-ui,sans-serif}
      .b{width:62px;height:62px;font-size:26px;background:#111526}.s{width:48px;height:48px;font-size:20px;background:#111526}
      .wide{padding:13px 16px;margin-top:8px;width:100%;max-width:360px}.p{background:#a78bfa;color:#05070f}.q{background:#2a3050;color:#f3f4f6}
      .done{margin-top:20px;width:100%;max-width:360px;text-align:center}.note{color:#9ca3af;font-size:13px;margin-top:10px;max-width:360px;text-align:center}
    </style><div class="w"><div class="top"><b>📋 Attendance · <span id="n"></span></b><button id="close" class="s" aria-label="Close">✕</button></div><div id="stage" style="width:100%;display:flex;flex-direction:column;align-items:center;flex:1"></div><p class="note">Photos are shown from UNIPA on this page only. Nothing is uploaded.</p></div>`;
    document.body.appendChild(deckHost);
    root.getElementById("close")!.addEventListener("click", () => deckHost.remove());
    const stage = root.getElementById("stage")!;
    const counter = root.getElementById("n")!;
    let index = 0;
    const history: number[] = [];

    const summary = () => {
      counter.textContent = "done";
      const count = (status: string) => roster.filter((student) => student.status === status).length;
      stage.innerHTML = `<div class="done"><p style="font-size:40px;margin:0">✅</p><b style="font-size:20px">✓ ${count("present")} present · ⏱ ${count("late")} late · ✕ ${count("absent")} absent</b><p id="msg" class="note"></p></div>
        <button id="fill" class="wide p">Fill UNIPA's attendance form</button><button id="copy" class="wide q">Copy for StudyOS</button><button id="undo" class="wide q">Back</button>`;
      const msg = root.getElementById("msg")!;
      root.getElementById("undo")!.addEventListener("click", () => { index = Math.max(0, roster.length - 1); render(); });
      root.getElementById("fill")!.addEventListener("click", () => {
        const filled = roster.filter((student) => student.status && fillRow(student)).length;
        msg.textContent = filled
          ? `Filled ${filled} of ${roster.length} rows (outlined in purple). Close this, check the page, then press UNIPA's own save button (登録 / 保存).`
          : "This page has no attendance controls to fill. Use Copy for StudyOS instead, or open UNIPA's attendance entry page.";
      });
      root.getElementById("copy")!.addEventListener("click", async () => {
        const lines = roster.filter((student) => student.status).map((student) => `${student.status}\t${student.studentNo}\t${student.name}`);
        const text = `${attendanceMarker}\nClass: ${document.title}\nDate: ${new Date().toISOString().slice(0, 10)}\n${lines.join("\n")}`;
        try {
          await navigator.clipboard.writeText(text);
          msg.textContent = "Copied (names and statuses only). In StudyOS: Teach → your class → Import from UNIPA.";
        } catch {
          msg.textContent = "Couldn't copy. Please try again.";
        }
      });
    };

    const decide = (status: "present" | "absent" | "late", card: HTMLElement) => {
      roster[index].status = status;
      history.push(index);
      card.style.transform = status === "present" ? "translate(140%,0) rotate(18deg)" : status === "absent" ? "translate(-140%,0) rotate(-18deg)" : "translate(0,-140%)";
      setTimeout(() => { index += 1; render(); }, 200);
    };

    const render = () => {
      if (index >= roster.length) return summary();
      const student = roster[index];
      counter.textContent = `${index + 1} of ${roster.length}`;
      stage.innerHTML = `<div class="card" id="card" role="group"><img alt=""><div class="who"><b></b><span></span></div><div class="tag" id="tag"></div></div>
        <div class="btns"><button class="s" id="back" aria-label="Undo">↩︎</button><button class="b" id="absent" aria-label="Absent" style="color:#fb7185">✕</button><button class="s" id="late" aria-label="Late" style="color:#fbbf24">⏱</button><button class="b" id="present" aria-label="Present" style="color:#34d399">✓</button></div>`;
      // Page content is set as text/attributes, never as HTML.
      root.getElementById("card")!.setAttribute("aria-label", `${student.name}. Swipe right present, left absent, up late.`);
      (root.querySelector("#card img") as HTMLImageElement).src = student.photo;
      (root.querySelector(".who b") as HTMLElement).textContent = student.name;
      (root.querySelector(".who span") as HTMLElement).textContent = student.studentNo;
      const card = root.getElementById("card") as HTMLElement;
      const tag = root.getElementById("tag") as HTMLElement;
      root.getElementById("present")!.addEventListener("click", () => decide("present", card));
      root.getElementById("absent")!.addEventListener("click", () => decide("absent", card));
      root.getElementById("late")!.addEventListener("click", () => decide("late", card));
      root.getElementById("back")!.addEventListener("click", () => { if (history.length) { index = history.pop()!; roster[index].status = undefined; render(); } });
      let startX = 0, startY = 0, dx = 0, dy = 0, dragging = false;
      card.addEventListener("pointerdown", (event) => { dragging = true; startX = event.clientX; startY = event.clientY; card.setPointerCapture(event.pointerId); card.style.transition = "none"; });
      card.addEventListener("pointermove", (event) => {
        if (!dragging) return;
        dx = event.clientX - startX; dy = event.clientY - startY;
        card.style.transform = `translate(${dx}px,${dy}px) rotate(${dx / 18}deg)`;
        const hint = dx > 40 ? ["present", "#34d399"] : dx < -40 ? ["absent", "#fb7185"] : dy < -40 ? ["late", "#fbbf24"] : null;
        tag.style.display = hint ? "block" : "none";
        if (hint) { tag.textContent = hint[0]; tag.style.color = hint[1]; tag.style.borderColor = hint[1]; }
      });
      const release = () => {
        if (!dragging) return;
        dragging = false;
        card.style.transition = "transform .2s";
        if (dx > 90) decide("present", card);
        else if (dx < -90) decide("absent", card);
        else if (dy < -90) decide("late", card);
        else { card.style.transform = ""; tag.style.display = "none"; }
        dx = 0; dy = 0;
      };
      card.addEventListener("pointerup", release);
      card.addEventListener("pointercancel", release);
    };
    render();
  };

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
    #all,#att{flex:1 1 100%;background:#a78bfa;color:#05070f}#go{flex:1;background:#2a3050;color:#f3f4f6}#x{background:#1f2440;color:#c7cbe0}
    button:disabled{opacity:.5}
  </style><div class="c"><b>📚 Send to StudyOS</b><p id="m">This page: ${tableCount} table${tableCount === 1 ? "" : "s"}. ${links.size ? `Found ${links.size} more UNIPA section${links.size === 1 ? "" : "s"} to read.` : ""} Nothing in UNIPA is changed.</p><div class="r">${roster.length >= 2 ? `<button id="att">📋 Take attendance (${roster.length} students)</button>` : ""}${links.size ? '<button id="all">Copy all of UNIPA</button>' : ""}<button id="go">Copy this page</button><button id="x" aria-label="Close">✕</button></div></div>`;
  document.body.appendChild(host);

  const message = shadow.getElementById("m")!;
  shadow.getElementById("att")?.addEventListener("click", attendanceDeck);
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
  const source = `(${sendToStudyOS.toString()})(${JSON.stringify(UNIPA_MARKER)},${MAX_CHARS},${JSON.stringify(appUrl)},${JSON.stringify(ATTENDANCE_MARKER)})`;
  return `javascript:${encodeURIComponent(source)}`;
}

export function isUnipaPayload(text: string) {
  return text.trimStart().startsWith(UNIPA_MARKER);
}

export function isAttendancePayload(text: string) {
  return text.trimStart().startsWith(ATTENDANCE_MARKER);
}

/** Parses "status<TAB>studentNo<TAB>name" lines copied from the UNIPA attendance deck. */
export function parseAttendancePayload(text: string) {
  return text.split(/\r?\n/).slice(1)
    .map((line) => line.split("\t"))
    .filter((cells) => cells.length >= 3 && ["present", "absent", "late"].includes(cells[0]))
    .map(([status, studentNo, ...name]) => ({ status: status as "present" | "absent" | "late", studentNo: studentNo.trim(), name: name.join(" ").trim() }));
}
