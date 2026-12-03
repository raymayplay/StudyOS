// Pure YGU UNIPA timetable parsing helpers shared by the browser import card and the StudyOS agent.
// Keep this file free of imports so it can run in the browser, on the server, and in node:test.

export type ScheduleProfile = "ygu" | "icla";
export type UnipaMeeting = { dayOfWeek: number; startTime: string; endTime: string; location: string; instructor: string };
export type UnipaCourse = { key: string; name: string; code: string; description: string; color: string; meetings: UnipaMeeting[] };

const colors = ["#8b5cf6", "#0ea5e9", "#10b981", "#f59e0b", "#f43f5e", "#14b8a6"];
const weekdays: Array<[RegExp, number]> = [
  [/^(sun(day)?|日(曜日?)?)$/i, 0],
  [/^(mon(day)?|月(曜日?)?)$/i, 1],
  [/^(tue(s|sday)?|火(曜日?)?)$/i, 2],
  [/^(wed(nesday)?|水(曜日?)?)$/i, 3],
  [/^(thu(r|rs|rsday)?|木(曜日?)?)$/i, 4],
  [/^(fri(day)?|金(曜日?)?)$/i, 5],
  [/^(sat(urday)?|土(曜日?)?)$/i, 6],
];

/** Published YGU class period times (https://www.ygu.ac.jp/news/4107/). */
export const periodTimes: Record<ScheduleProfile, Array<[string, string]>> = {
  ygu: [["08:30", "10:15"], ["10:25", "12:10"], ["13:00", "14:45"], ["14:55", "16:40"], ["16:50", "18:35"]],
  icla: [["09:00", "10:15"], ["10:25", "11:40"], ["12:40", "13:55"], ["14:05", "15:20"], ["15:30", "16:45"]],
};

export function matchDay(value: string) {
  const normalized = value.trim().toLowerCase().replace(/[()（）.]/g, "");
  return weekdays.find(([pattern]) => pattern.test(normalized))?.[1];
}

function toFullWidthDigitsAscii(value: string) {
  return value.replace(/[０-９]/g, (digit) => String.fromCharCode(digit.charCodeAt(0) - 0xfee0));
}

export function makeMeeting(details: string, profile: ScheduleProfile): UnipaMeeting[] {
  const text = toFullWidthDigitsAscii(details);
  const dayOfWeek = text
    .split(/[\s,/|・]+/)
    .flatMap((token) => [token, token.replace(/\d+.*$/, "")])
    .map(matchDay)
    .find((day) => day !== undefined);
  if (dayOfWeek === undefined) return [];
  const time = /(\d{1,2}):(\d{2})\s*(?:-|–|—|to|〜|~|～)\s*(\d{1,2}):(\d{2})/i.exec(text);
  if (time) return [{ dayOfWeek, startTime: `${time[1].padStart(2, "0")}:${time[2]}`, endTime: `${time[3].padStart(2, "0")}:${time[4]}`, location: "", instructor: "" }];
  const periodMatch = /(?:period\s*([1-5])|([1-5])\s*(?:時限|限)|[（(]([1-5])[）)]|\b([1-5])\s*(?:st|nd|rd|th)?\s*period\b|[月火水木金土日]\s*([1-5])|(?:^|\s)([1-5])(?:\s|$))/i.exec(text);
  const period = periodMatch?.slice(1).find(Boolean);
  if (!period) return [];
  const [startTime, endTime] = periodTimes[profile][Number(period) - 1];
  return [{ dayOfWeek, startTime, endTime, location: "", instructor: "" }];
}

function mergeCourse(target: UnipaCourse[], course: UnipaCourse) {
  const existing = target.find((item) => item.code.toLowerCase() === course.code.toLowerCase() && item.name.toLowerCase() === course.name.toLowerCase());
  if (!existing) {
    target.push(course);
    return;
  }
  existing.description = [...new Set([existing.description, course.description].filter(Boolean))].join(" · ").slice(0, 800);
  for (const meeting of course.meetings) {
    if (!existing.meetings.some((item) => item.dayOfWeek === meeting.dayOfWeek && item.startTime === meeting.startTime && item.endTime === meeting.endTime)) existing.meetings.push(meeting);
  }
}

/** Parse copied UNIPA rows (tab, comma, or wide-space separated) into candidate courses. */
export function parseCourseRows(value: string, profile: ScheduleProfile): UnipaCourse[] {
  const rows = value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    .map((line) => line.split(line.includes("\t") ? "\t" : line.includes(",") ? "," : /\s{2,}/).map((cell) => cell.trim()).filter(Boolean));
  if (!rows.length) return [];
  const first = rows[0].join(" ").toLowerCase();
  const dataRows = /(course|class|subject|科目|授業|曜日|時間割)/.test(first) ? rows.slice(1) : rows;
  const imported: UnipaCourse[] = [];
  for (const [index, cells] of dataRows.slice(0, 160).entries()) {
    if (!cells.length) continue;
    const leadingNumber = /^\d+$/.test(cells[0]);
    const codeCandidate = cells[leadingNumber ? 1 : 0] ?? "";
    const hasCode = /[a-zA-Z]/.test(codeCandidate) || /^\d{4,}$/.test(codeCandidate);
    const nameIndex = hasCode ? (leadingNumber ? 2 : 1) : 0;
    const name = (cells[nameIndex] ?? "").trim();
    if (!name || /^(period|class|course|subject|時限)$/i.test(name)) continue;
    const details = cells.filter((_, cellIndex) => cellIndex !== nameIndex && cellIndex !== (hasCode ? (leadingNumber ? 1 : 0) : -1));
    const description = details.join(" · ").slice(0, 800);
    const code = (hasCode ? codeCandidate : `UNIPA-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 55) || index + 1}`).slice(0, 80);
    // Keep the room (e.g. B105, 講義室3) on the class time when a cell looks like one.
    const room = details.find((cell) => /^[A-Z]{0,2}-?\d{2,4}[A-Z]?$|教室|講義室|\broom\b/i.test(cell)) ?? "";
    mergeCourse(imported, {
      key: `${code}-${name}-${index}`,
      name: name.slice(0, 160), code, description, color: colors[index % colors.length],
      meetings: makeMeeting(cells.join(" "), profile).map((meeting) => ({ ...meeting, location: room.slice(0, 160) })),
    });
  }
  return imported;
}

/**
 * Convert timetable grids (weekdays across the top, periods down the side) given as tab-separated
 * text blocks into one tab-separated row per class: code, name, details, "Day Period N", room.
 * Cells may hold several lines joined with " | " (code, name, room, teacher).
 */
export function gridRowsFromTables(text: string) {
  const output: string[] = [];
  for (const block of text.split(/\n\s*\n/)) {
    const rows = block.split(/\r?\n/).map((line) => line.split("\t").map((cell) => cell.trim()));
    const headerIndex = rows.findIndex((row) => row.filter((cell) => matchDay(cell) !== undefined).length >= 3);
    if (headerIndex < 0) continue;
    const dayColumns = rows[headerIndex].map((value, index) => ({ value, index, day: matchDay(value) })).filter((item) => item.day !== undefined);
    for (const row of rows.slice(headerIndex + 1)) {
      const firstCell = toFullWidthDigitsAscii(row[0] || "");
      const period = /([1-7])\s*(?:st|nd|rd|th)?\s*(?:period|\u6642\u9650|\u9650)/i.exec(firstCell)?.[1] || /^([1-7])$/.exec(firstCell)?.[1];
      if (!period) continue;
      for (const column of dayColumns) {
        const cellText = row[column.index]?.trim();
        if (!cellText || /^(?:-|\u2014|\u2013|\s)+$/.test(cellText)) continue;
        const parts = cellText.split(/\s*\|\s*/).filter(Boolean);
        const code = parts.find((part) => /\b[A-Z]{2,}[A-Z0-9/-]*\d[A-Z0-9/-]*\b/.test(part));
        const name = parts.find((part) => part !== code && !/\b(?:room|classroom)\b/i.test(part) && !/^[A-Z]?\d{2,4}$/.test(part)) || parts[0];
        if (!name) continue;
        const room = parts.find((part) => part !== name && /\b(?:room|classroom|[A-Z]\d{2,4})\b|教室|講義室/i.test(part)) || "";
        output.push([code || `UNIPA-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 55)}`, name, parts.filter((part) => part !== name && part !== code && part !== room).join(" "), `${column.value} Period ${period}`, room].join("\t"));
      }
    }
  }
  return output.join("\n");
}

/**
 * Convert a saved UNIPA timetable/registered-course HTML page into tab-separated rows.
 * Browser-only: requires DOMParser.
 */
export function extractUnipaHtml(html: string) {
  const document = new DOMParser().parseFromString(html, "text/html");
  const tables = Array.from(document.querySelectorAll("table"));
  const output: string[] = [];
  for (const table of tables) {
    const rows = Array.from(table.querySelectorAll("tr")).map((row) => Array.from(row.querySelectorAll("th,td")).map((cell) => (cell as HTMLElement).innerText || cell.textContent || "").map((value) => value.split(/[\r\n]+/).map((part) => part.trim()).filter(Boolean).join(" | ")));
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
      const row = rows[rowIndex];
      const dayColumns = row.map((value, index) => ({ value, index, day: matchDay(value) })).filter((item): item is { value: string; index: number; day: number } => item.day !== undefined);
      if (dayColumns.length < 3) continue;
      for (const classRow of rows.slice(rowIndex + 1)) {
        const firstCell = toFullWidthDigitsAscii(classRow[0] || "");
        const period = /([1-5])\s*(?:st|nd|rd|th)?\s*(?:period|時限|限)/i.exec(firstCell)?.[1] || /^([1-5])$/.exec(firstCell)?.[1];
        if (!period) continue;
        for (const column of dayColumns) {
          const cellText = classRow[column.index]?.trim();
          if (!cellText || /^(?:-|—|–|\s)+$/.test(cellText)) continue;
          const parts = cellText.split(/\s*\|\s*/).filter(Boolean);
          const code = parts.find((part) => /\b[A-Z]{2,}[A-Z0-9/-]*\d[A-Z0-9/-]*\b/.test(part));
          const name = parts.find((part) => part !== code && !/\b(?:room|classroom)\b/i.test(part)) || parts[0];
          if (!name) continue;
          const room = parts.find((part) => /\b(?:room|classroom|[A-Z]\d{2,4})\b/i.test(part)) || "";
          output.push([code || `UNIPA-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 55)}`, name, parts.filter((part) => part !== name && part !== code && part !== room).join(" "), `${column.value} Period ${period}`, room].join("\t"));
        }
      }
      break;
    }
  }
  return output.join("\n") || Array.from(document.querySelectorAll("table tr")).map((row) => Array.from(row.querySelectorAll("th,td")).map((cell) => cell.textContent?.replace(/\s+/g, " ").trim() || "").join("\t")).join("\n");
}

/** Readable page text for the agent: structured timetable rows first, then the rest of the page text. */
export function extractUnipaPageForAgent(html: string) {
  const rows = extractUnipaHtml(html);
  const document = new DOMParser().parseFromString(html, "text/html");
  document.querySelectorAll("script,style,noscript").forEach((node) => node.remove());
  const pageText = (document.body?.textContent || "").replace(/[ \t ]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  return `### Timetable rows detected (tab separated)\n${rows || "(none)"}\n\n### Full page text\n${pageText}`;
}
