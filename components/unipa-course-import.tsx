"use client";

import { useActionState, useMemo, useState } from "react";
import { ClipboardPaste, FileUp, Plus } from "lucide-react";

import { importCourses } from "@/lib/actions";
import { extractUnipaHtml, parseCourseRows, type ScheduleProfile } from "@/lib/unipa";

export function UnipaCourseImport() {
  const [pasted, setPasted] = useState("");
  const [profile, setProfile] = useState<ScheduleProfile>("ygu");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [fileMessage, setFileMessage] = useState("");
  const [state, action, pending] = useActionState(importCourses, "");
  const courses = useMemo(() => parseCourseRows(pasted, profile), [pasted, profile]);

  function updatePasted(value: string) {
    setPasted(value);
    setSelected(new Set(parseCourseRows(value, profile).map((course) => course.key)));
  }

  async function importSavedPage(file: File | undefined) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setFileMessage("Choose an HTML page smaller than 5 MB.");
      return;
    }
    try {
      updatePasted(extractUnipaHtml(await file.text()));
      setFileMessage("Saved page read in your browser. Review detected classes and times before importing.");
    } catch {
      setFileMessage("Could not read that page. Copy the course rows from UNIPA and paste them instead.");
    }
  }

  const chosenCourses = courses.filter((course) => selected.has(course.key));
  return <section className="card rounded-3xl p-5">
    <div className="flex items-start gap-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-200"><ClipboardPaste className="h-5 w-5" /></div>
      <div><h3 className="text-lg font-semibold text-white">Import classes from YGU UNIPA</h3><p className="mt-1 text-sm leading-6 text-slate-400">Paste copied rows or choose a saved timetable page. Review and select classes before importing; nothing is sent to UNIPA. Tip: you can also attach the page or paste rows into the StudyOS agent and ask it to set up your timetable.</p></div>
    </div>
    <label className="mt-4 block text-sm font-medium text-slate-200">Pasted course list<textarea value={pasted} onChange={(event) => updatePasted(event.target.value)} placeholder={"Course code\tCourse name\tInstructor\tDay / period\tRoom\nDATA100\tIntroduction to Computer Science\tParida\tTue 3\tC201"} className="mt-2 min-h-32 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white placeholder:text-slate-500" /></label>
    <label className="mt-3 block max-w-sm text-sm font-medium text-slate-200">Timetable profile<select value={profile} onChange={(event) => setProfile(event.target.value as ScheduleProfile)} className="mt-2 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-white"><option value="ygu">YGU standard · 105 minute classes</option><option value="icla">iCLA · 75 minute classes</option></select></label>
    <p className="mt-1 text-xs text-slate-500">Period times use YGU&apos;s published schedules. You can review or adjust every imported time on the Timetable page.</p>
    <a href="https://www.ygu.ac.jp/news/4107/" target="_blank" rel="noreferrer" className="text-xs text-violet-300 underline">YGU period time information</a>
    <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/15 px-4 py-2.5 text-sm font-semibold text-slate-200 hover:bg-white/5"><FileUp className="h-4 w-4" /> Import a saved UNIPA page<input type="file" accept="text/html,.html,.htm" className="sr-only" onChange={(event) => void importSavedPage(event.target.files?.[0])} /></label>
    <p className="mt-2 text-xs leading-5 text-slate-500">Open your UNIPA timetable or registered-course page, save the page from your browser, then choose its HTML file. StudyOS parses it locally before showing the preview.</p>
    {fileMessage && <p role="status" aria-live="polite" className="mt-2 text-sm text-sky-200">{fileMessage}</p>}
    {courses.length > 0 && <form action={action} className="mt-4">
      <input type="hidden" name="courses" value={JSON.stringify(chosenCourses.map((course) => ({ name: course.name, code: course.code, description: course.description, color: course.color, meetings: course.meetings })))} />
      <div className="max-h-72 space-y-2 overflow-y-auto rounded-2xl border border-white/10 bg-slate-950/25 p-3">{courses.map((course) => <label key={course.key} className="flex cursor-pointer items-start gap-3 rounded-xl px-2 py-2 hover:bg-white/5"><input type="checkbox" checked={selected.has(course.key)} onChange={() => setSelected((current) => { const next = new Set(current); if (next.has(course.key)) next.delete(course.key); else next.add(course.key); return next; })} className="mt-1 h-4 w-4 accent-violet-500" /><span className="min-w-0"><span className="block font-medium text-white">{course.name}</span><span className="block text-xs text-slate-400">{course.code}{course.description ? ` · ${course.description}` : ""}{course.meetings.map((meeting) => ` · ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][meeting.dayOfWeek]} ${meeting.startTime}–${meeting.endTime}`).join("")}</span></span></label>)}</div>
      <button type="submit" disabled={pending || chosenCourses.length === 0} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-400"><Plus className="h-4 w-4" />{pending ? "Importing…" : `Add ${chosenCourses.length} selected class${chosenCourses.length === 1 ? "" : "es"}`}</button>
    </form>}
    {pasted.trim() && courses.length === 0 && <p role="alert" className="mt-3 text-sm text-amber-200">No course rows were recognized. Paste one class per line, with tabs, commas, or wide spaces between columns.</p>}
    {state && <p role="status" aria-live="polite" className="mt-3 text-sm text-sky-200">{state}</p>}
  </section>;
}
