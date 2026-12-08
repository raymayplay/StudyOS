import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  ArrowLeft, Camera, Check, Clock, Download, FileText, GraduationCap, Paperclip, Plus, Share, ShieldCheck, Trash2, Undo2, UserPlus, Users, X,
} from "lucide-react";

import { api } from "../social";
import { isAttendancePayload, parseAttendancePayload } from "../unipaButton";
import { fileToBase64, photoToDataUrl, saveFile } from "../files";
import { Avatar, Button, Empty, Field, inputClass, Row, Screen, Section, Sheet, Toast } from "../ui";

type ClassSummary = { id: string; name: string; code: string };
export type Student = { key: string; userId?: string; name: string; studentNo: string; photo?: string; source: "app" | "manual" };
type Status = "present" | "absent" | "late";
type Report = {
  sessions: Array<{ id: string; title: string; date: string; marks: Record<string, Status>; counts: Record<Status, number> }>;
  students: Array<{ key: string; name: string; studentNo: string; present: number; late: number; absent: number }>;
};
export type Note = { id: string; title: string; body: string; file?: { name: string; type: string; size: number }; author: string; createdAt: string };

// ---------- Class list ----------

export function Teach({ onOpen }: { onOpen: (classId: string) => void }) {
  const [classes, setClasses] = useState<ClassSummary[] | null>(null);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      setClasses((await api<{ teaching: ClassSummary[] }>("classes")).teaching);
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, []);
  useEffect(() => {
    const first = window.setTimeout(load, 0);
    return () => window.clearTimeout(first);
  }, [load]);

  return <Screen title="Teach" action={<button type="button" onClick={() => setCreating(true)} aria-label="New class" className="mb-1 rounded-full bg-accent p-2 text-white dark:text-[#05070f]"><Plus className="h-5 w-5" /></button>}>
    {error && <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
    {classes?.length === 0 && <div className="rounded-2xl bg-surface"><Empty icon={<GraduationCap className="h-6 w-6" />} title="Create your first class" text="Students join with a code from their StudyOS app. Then swipe to take attendance and share notes and files." action={<Button onClick={() => setCreating(true)}><Plus className="h-4 w-4" /> New class</Button>} /></div>}
    {classes && classes.length > 0 && <Section title="Your classes">
      {classes.map((item) => <Row key={item.id} onClick={() => onOpen(item.id)}>
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent"><GraduationCap className="h-5 w-5" /></span>
        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{item.name}</span><span className="block text-sm text-muted">Join code {item.code}</span></span>
      </Row>)}
    </Section>}
    <p className="flex items-start gap-2 px-2 text-xs text-muted"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" /> Student photos and attendance are personal data. Use them only with your students' consent and as your university allows.</p>
    {creating && <CreateClassSheet onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); onOpen(id); }} />}
  </Screen>;
}

function CreateClassSheet({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  return <Sheet title="New class" onClose={onClose}>
    <Field label="Class name"><input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="Academic Writing (ENG210)" className={inputClass} /></Field>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    <Button className="w-full py-3" disabled={!name.trim()} onClick={() => void api<{ id: string }>("classes", { method: "POST", body: { name } }).then((created) => onCreated(created.id)).catch((failure: Error) => setError(failure.message))}>Create class</Button>
  </Sheet>;
}

// ---------- One class (professor) ----------

export function TeachClass({ classId, onBack }: { classId: string; onBack: () => void }) {
  const [tab, setTab] = useState<"attendance" | "students" | "notes">("attendance");
  const [info, setInfo] = useState<{ name: string; code?: string } | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [deck, setDeck] = useState<{ sessionId: string; title: string } | null>(null);
  const [toast, setToast] = useState("");
  const [sheet, setSheet] = useState<"student" | "note" | null>(null);
  const [editing, setEditing] = useState<Student | null>(null);

  const load = useCallback(async () => {
    try {
      const [roster, attendance, noteData] = await Promise.all([
        api<{ students: Student[] }>(`classes/${classId}/roster`),
        api<Report>(`classes/${classId}/attendance`),
        api<{ class: { name: string; code?: string }; notes: Note[] }>(`classes/${classId}/notes`),
      ]);
      setStudents(roster.students);
      setReport(attendance);
      setNotes(noteData.notes);
      setInfo(noteData.class);
    } catch (failure) {
      setToast((failure as Error).message);
    }
  }, [classId]);
  useEffect(() => {
    const first = window.setTimeout(load, 0);
    return () => window.clearTimeout(first);
  }, [load]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const startAttendance = async () => {
    if (!students.length) return setToast("Add students first, or share the join code.");
    const session = await api<{ id: string; title: string }>(`classes/${classId}/sessions`, { method: "POST", body: { title: "" } });
    setDeck({ sessionId: session.id, title: session.title });
  };

  // Attendance taken on UNIPA's own roster page (photos stayed in UNIPA; only names and statuses come here).
  const importFromUnipa = async () => {
    let text = "";
    try {
      text = await navigator.clipboard.readText();
    } catch {
      return setToast("Allow Paste when your iPhone asks.");
    }
    if (!isAttendancePayload(text)) return setToast("Nothing copied yet. On UNIPA's class list, tap Send to StudyOS → Take attendance → Copy for StudyOS.");
    const rows = parseAttendancePayload(text);
    if (!rows.length) return setToast("No attendance found in what you copied.");
    const roster = [...students];
    const marks: Array<{ student: string; status: string }> = [];
    for (const row of rows) {
      let match = roster.find((student) => row.studentNo && student.studentNo === row.studentNo) ?? roster.find((student) => student.name.replace(/\s/g, "") === row.name.replace(/\s/g, ""));
      if (!match) {
        match = await api<Student>(`classes/${classId}/roster`, { method: "POST", body: { name: row.name, studentNo: row.studentNo } });
        roster.push(match);
      }
      marks.push({ student: match.key, status: row.status });
    }
    const date = /Date: (\d{4}-\d{2}-\d{2})/.exec(text)?.[1] ?? "";
    const session = await api<{ id: string }>(`classes/${classId}/sessions`, { method: "POST", body: { title: `UNIPA attendance ${date}`.trim(), date } });
    await api(`classes/${classId}/sessions/${session.id}`, { method: "POST", body: { marks } });
    setToast(`Imported attendance for ${marks.length} students`);
    await load();
  };

  const exportCsv = async () => {
    if (!report) return;
    const header = ["Student", "Student no.", ...report.sessions.slice().reverse().map((session) => session.date), "Present", "Late", "Absent"];
    const lines = report.students.map((student) => [student.name, student.studentNo, ...report.sessions.slice().reverse().map((session) => session.marks[student.key] ?? ""), student.present, student.late, student.absent]);
    const csv = [header, ...lines].map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
    await saveFile(`${info?.name ?? "class"} attendance.csv`, "text/csv", btoa(unescape(encodeURIComponent(`﻿${csv}`))));
  };

  const shareCode = async () => {
    const text = `Join my class "${info?.name}" in StudyOS: Today → School classes → Join, code ${info?.code}`;
    try {
      if (navigator.share) return await navigator.share({ text });
      await navigator.clipboard.writeText(info?.code ?? "");
      setToast("Code copied");
    } catch {
      // Share sheet dismissed.
    }
  };

  if (deck) return <SwipeAttendance classId={classId} sessionId={deck.sessionId} title={deck.title} students={students} onDone={() => { setDeck(null); void load(); }} />;

  return <div className="tabbar-space mx-auto min-h-full max-w-xl">
    <header className="safe-top sticky top-0 z-20 flex items-center gap-2 bg-bg/90 px-3 pb-2 backdrop-blur-xl">
      <button type="button" onClick={onBack} aria-label="Back to classes" className="mt-2 rounded-full p-1.5 text-accent"><ArrowLeft className="h-6 w-6" /></button>
      <div className="mt-2 min-w-0 flex-1"><p className="truncate font-semibold">{info?.name ?? "Class"}</p><p className="text-xs text-muted">{students.length} students</p></div>
      {info?.code && <button type="button" onClick={() => void shareCode()} className="mt-2 flex items-center gap-1 rounded-full bg-accent-soft px-3 py-1.5 text-sm font-bold tracking-widest text-accent"><Share className="h-4 w-4" />{info.code}</button>}
    </header>
    <div className="space-y-4 px-4">
      <div className="grid grid-cols-3 rounded-xl bg-surface-2 p-1 text-sm font-medium">
        {(["attendance", "students", "notes"] as const).map((value) => <button key={value} type="button" onClick={() => setTab(value)} className={`rounded-lg py-1.5 capitalize ${tab === value ? "bg-surface shadow-sm" : "text-muted"}`}>{value}</button>)}
      </div>

      {tab === "attendance" && <>
        <button type="button" onClick={() => void startAttendance()} className="flex w-full items-center gap-3 rounded-2xl bg-accent p-4 text-left text-white active:scale-[0.99] dark:text-[#05070f]">
          <Users className="h-7 w-7 shrink-0" />
          <span className="flex-1"><span className="block font-semibold">Take attendance</span><span className="block text-sm opacity-85">Swipe right = present · left = absent · up = late</span></span>
        </button>
        <button type="button" onClick={() => void importFromUnipa()} className="flex w-full items-center gap-3 rounded-2xl bg-surface p-4 text-left active:scale-[0.99]">
          <GraduationCap className="h-6 w-6 shrink-0 text-accent" />
          <span className="flex-1"><span className="block font-semibold">Import from UNIPA</span><span className="block text-sm text-muted">Swiped on UNIPA's class list with its photos? Bring the results here.</span></span>
        </button>
        {report && report.sessions.length > 0 && <Section title="Past classes" action={<button type="button" onClick={() => void exportCsv()} className="flex items-center gap-1 text-sm font-medium text-accent"><Download className="h-4 w-4" /> Export</button>}>
          {report.sessions.map((session) => <Row key={session.id} onClick={() => setDeck({ sessionId: session.id, title: session.title })}>
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{session.title}</span><span className="block text-sm text-muted">✓ {session.counts.present} · ⏱ {session.counts.late} · ✕ {session.counts.absent}</span></span>
            <span className="text-sm text-accent">Edit</span>
          </Row>)}
        </Section>}
        {report && report.students.length > 0 && report.sessions.length > 0 && <Section title="By student">
          {report.students.slice().sort((a, b) => b.absent - a.absent).map((student) => <Row key={student.key}>
            <span className="min-w-0 flex-1 truncate font-medium">{student.name}</span>
            <span className={`text-sm ${student.absent >= 3 ? "font-semibold text-danger" : "text-muted"}`}>✓{student.present} ⏱{student.late} ✕{student.absent}</span>
          </Row>)}
        </Section>}
      </>}

      {tab === "students" && <>
        <div className="grid grid-cols-2 gap-3">
          <Button onClick={() => setSheet("student")}><UserPlus className="h-4 w-4" /> Add student</Button>
          <Button kind="soft" onClick={() => void shareCode()}><Share className="h-4 w-4" /> Share code</Button>
        </div>
        <Section title={`Students (${students.length})`}>
          {students.length === 0 ? <Empty icon={<Users className="h-6 w-6" />} title="No students yet" text={`Students open StudyOS → Today → School classes → Join and enter ${info?.code ?? "the code"}. You can also add them yourself.`} />
            : students.map((student) => <Row key={student.key} onClick={() => setEditing(student)}>
              <StudentPhoto student={student} size={44} />
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{student.name}</span><span className="block text-sm text-muted">{student.studentNo || (student.source === "app" ? "Joined in the app" : "Added by you")}{student.photo ? "" : " · no photo"}</span></span>
            </Row>)}
        </Section>
      </>}

      {tab === "notes" && <>
        <Button className="w-full" onClick={() => setSheet("note")}><Plus className="h-4 w-4" /> Post notes or a file</Button>
        <NotesList classId={classId} notes={notes} canDelete onDeleted={() => void load()} />
      </>}
    </div>
    {sheet === "student" && <StudentSheet classId={classId} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); void load(); }} />}
    {editing && <StudentSheet classId={classId} student={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />}
    {sheet === "note" && <NoteSheet classId={classId} onClose={() => setSheet(null)} onPosted={() => { setSheet(null); setToast("Posted to your class"); void load(); }} />}
    {toast && <Toast text={toast} />}
  </div>;
}

export function StudentPhoto({ student, size }: { student: Pick<Student, "name" | "key" | "photo">; size: number }) {
  return student.photo
    ? <img src={student.photo} alt="" className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
    : <Avatar name={student.name} seed={student.key} size={size} />;
}

// ---------- Tinder-style attendance ----------

function SwipeAttendance({ classId, sessionId, title, students, onDone }: { classId: string; sessionId: string; title: string; students: Student[]; onDone: () => void }) {
  const [index, setIndex] = useState(0);
  const [marks, setMarks] = useState<Record<string, Status>>({});
  const [drag, setDrag] = useState({ x: 0, y: 0, active: false });
  const [leaving, setLeaving] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const start = useRef<{ x: number; y: number } | null>(null);
  const current = students[index];

  const decide = useCallback((status: Status) => {
    if (!current || leaving) return;
    setLeaving(status);
    setMarks((previous) => ({ ...previous, [current.key]: status }));
    // Save each swipe straight away, so nothing is lost if the professor closes the app.
    void api(`classes/${classId}/sessions/${sessionId}`, { method: "POST", body: { marks: [{ student: current.key, status }] } }).catch((failure: Error) => setError(failure.message));
    window.setTimeout(() => {
      setIndex((value) => value + 1);
      setDrag({ x: 0, y: 0, active: false });
      setLeaving(null);
    }, 220);
  }, [classId, current, leaving, sessionId]);

  const undo = () => {
    if (index === 0 || leaving) return;
    const previous = students[index - 1];
    setIndex(index - 1);
    setMarks((all) => {
      const next = { ...all };
      delete next[previous.key];
      return next;
    });
    void api(`classes/${classId}/sessions/${sessionId}?student=${encodeURIComponent(previous.key)}`, { method: "DELETE" });
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") decide("present");
      else if (event.key === "ArrowLeft") decide("absent");
      else if (event.key === "ArrowUp") decide("late");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [decide]);

  const onDown = (event: ReactPointerEvent) => {
    start.current = { x: event.clientX, y: event.clientY };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    setDrag({ x: 0, y: 0, active: true });
  };
  const onMove = (event: ReactPointerEvent) => {
    if (!start.current) return;
    setDrag({ x: event.clientX - start.current.x, y: event.clientY - start.current.y, active: true });
  };
  const onUp = () => {
    start.current = null;
    if (drag.x > 90) decide("present");
    else if (drag.x < -90) decide("absent");
    else if (drag.y < -90) decide("late");
    else setDrag({ x: 0, y: 0, active: false });
  };

  const counts = { present: 0, late: 0, absent: 0 } as Record<Status, number>;
  Object.values(marks).forEach((status) => { counts[status] += 1; });
  const fly = leaving === "present" ? "translate(140%, 0) rotate(20deg)" : leaving === "absent" ? "translate(-140%, 0) rotate(-20deg)" : leaving === "late" ? "translate(0, -140%)" : `translate(${drag.x}px, ${drag.y}px) rotate(${drag.x / 18}deg)`;
  const hint = leaving ?? (drag.x > 40 ? "present" : drag.x < -40 ? "absent" : drag.y < -40 ? "late" : null);

  return <div className="tabbar-space mx-auto flex min-h-full max-w-xl flex-col">
    <header className="safe-top flex items-center gap-2 px-3 pb-2">
      <button type="button" onClick={onDone} aria-label="Finish attendance" className="mt-2 rounded-full p-1.5 text-accent"><ArrowLeft className="h-6 w-6" /></button>
      <div className="mt-2 min-w-0 flex-1"><p className="truncate font-semibold">{title}</p><p className="text-xs text-muted">{Math.min(index + 1, students.length)} of {students.length} · ✓ {counts.present} · ⏱ {counts.late} · ✕ {counts.absent}</p></div>
    </header>
    {error && <p role="alert" className="mx-4 rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}

    {current ? <>
      <div className="relative mx-auto mt-2 w-full max-w-sm flex-1 px-6">
        {students[index + 1] && <div className="absolute inset-x-10 top-4 h-[420px] rounded-3xl bg-surface opacity-60" />}
        <div
          role="group"
          aria-label={`${current.name}. Swipe right for present, left for absent, up for late.`}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
          className="relative h-[440px] touch-none select-none overflow-hidden rounded-3xl bg-surface shadow-xl"
          style={{ transform: fly, transition: drag.active && !leaving ? "none" : "transform 0.22s ease-out" }}
        >
          {current.photo
            ? <img src={current.photo} alt="" draggable={false} className="h-[340px] w-full object-cover" />
            : <div className="flex h-[340px] items-center justify-center bg-accent-soft"><Avatar name={current.name} seed={current.key} size={140} /></div>}
          <div className="p-4"><p className="text-2xl font-bold">{current.name}</p><p className="text-sm text-muted">{current.studentNo || (current.photo ? "" : "No photo yet")}</p></div>
          {hint && <span className={`absolute left-4 top-4 rounded-xl border-4 px-3 py-1 text-xl font-black uppercase tracking-wider ${hint === "present" ? "border-ok text-ok" : hint === "absent" ? "border-danger text-danger" : "border-amber-400 text-amber-500"}`}>{hint}</span>}
        </div>
      </div>
      <div className="mt-6 flex items-center justify-center gap-4 pb-4">
        <button type="button" onClick={undo} disabled={index === 0} aria-label="Undo" className="flex h-12 w-12 items-center justify-center rounded-full bg-surface text-muted shadow disabled:opacity-30"><Undo2 className="h-5 w-5" /></button>
        <button type="button" onClick={() => decide("absent")} aria-label="Absent" className="flex h-16 w-16 items-center justify-center rounded-full bg-surface text-danger shadow-lg"><X className="h-8 w-8" /></button>
        <button type="button" onClick={() => decide("late")} aria-label="Late" className="flex h-12 w-12 items-center justify-center rounded-full bg-surface text-amber-500 shadow"><Clock className="h-5 w-5" /></button>
        <button type="button" onClick={() => decide("present")} aria-label="Present" className="flex h-16 w-16 items-center justify-center rounded-full bg-surface text-ok shadow-lg"><Check className="h-8 w-8" /></button>
      </div>
    </> : <div className="mx-4 mt-6 space-y-4">
      <div className="rounded-3xl bg-surface p-6 text-center">
        <p className="text-4xl">✅</p>
        <p className="mt-2 text-xl font-semibold">Attendance saved</p>
        <p className="mt-1 text-muted">✓ {counts.present} present · ⏱ {counts.late} late · ✕ {counts.absent} absent</p>
      </div>
      {counts.absent + counts.late > 0 && <Section title="Not present">
        {students.filter((student) => marks[student.key] && marks[student.key] !== "present").map((student) => <Row key={student.key}>
          <StudentPhoto student={student} size={36} />
          <span className="flex-1 truncate">{student.name}</span>
          <span className="text-sm text-muted">{marks[student.key]}</span>
        </Row>)}
      </Section>}
      <Button className="w-full py-3" onClick={onDone}>Done</Button>
    </div>}
  </div>;
}

// ---------- Sheets & notes ----------

function StudentSheet({ classId, student, onClose, onSaved }: { classId: string; student?: Student; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(student?.name ?? "");
  const [studentNo, setStudentNo] = useState(student?.studentNo ?? "");
  const [photo, setPhoto] = useState<string | undefined>(student?.photo);
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement | null>(null);
  const save = async () => {
    try {
      if (student) await api(`classes/${classId}/roster/${encodeURIComponent(student.key)}`, { method: "PATCH", body: { name, studentNo, ...(photo !== student.photo ? { photo: photo ?? null } : {}) } });
      else await api(`classes/${classId}/roster`, { method: "POST", body: { name, studentNo, photo } });
      onSaved();
    } catch (failure) {
      setError((failure as Error).message);
    }
  };
  return <Sheet title={student ? "Student" : "Add student"} onClose={onClose}>
    <button type="button" onClick={() => fileInput.current?.click()} className="mx-auto flex flex-col items-center gap-2">
      {photo ? <img src={photo} alt="" className="h-28 w-28 rounded-full object-cover" /> : <span className="flex h-28 w-28 items-center justify-center rounded-full bg-accent-soft text-accent"><Camera className="h-8 w-8" /></span>}
      <span className="text-sm font-medium text-accent">{photo ? "Change photo" : "Add photo"}</span>
    </button>
    <input ref={fileInput} type="file" accept="image/*" className="hidden" onChange={async (event) => { const file = event.target.files?.[0]; if (file) { try { setPhoto(await photoToDataUrl(file)); } catch (failure) { setError((failure as Error).message); } } event.target.value = ""; }} />
    <Field label="Name"><input value={name} onChange={(event) => setName(event.target.value)} placeholder="Ken Sato" className={inputClass} /></Field>
    <Field label="Student number (optional)"><input value={studentNo} onChange={(event) => setStudentNo(event.target.value)} placeholder="S1234" className={inputClass} /></Field>
    {student?.source === "app" && !student.photo && <p className="text-xs text-muted">This student can also add their own photo in StudyOS → Settings.</p>}
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    <Button className="w-full py-3" disabled={!name.trim()} onClick={() => void save()}>Save</Button>
    {student && <Button kind="danger" className="w-full" onClick={() => { if (confirm(`Remove ${student.name} from this class?`)) void api(`classes/${classId}/roster/${encodeURIComponent(student.key)}`, { method: "DELETE" }).then(onSaved); }}><Trash2 className="h-4 w-4" /> Remove from class</Button>}
  </Sheet>;
}

function NoteSheet({ classId, onClose, onPosted }: { classId: string; onClose: () => void; onPosted: () => void }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const post = async () => {
    if (file && file.size > 3 * 1024 * 1024) return setError("Files can be up to 3 MB. Split it, or paste a link in the note.");
    setBusy(true);
    try {
      await api(`classes/${classId}/notes`, { method: "POST", body: { title, body, ...(file ? { file: { name: file.name, type: file.type, data: await fileToBase64(file) } } : {}) } });
      onPosted();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  return <Sheet title="Post to class" onClose={onClose}>
    <Field label="Title"><input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Lecture 3 slides" className={inputClass} /></Field>
    <Field label="Notes (optional)"><textarea value={body} onChange={(event) => setBody(event.target.value)} rows={5} placeholder="Key points, reading, homework…" className={inputClass} /></Field>
    <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-line px-4 py-3 text-sm">
      <Paperclip className="h-4 w-4 text-accent" /><span className="min-w-0 flex-1 truncate">{file ? `${file.name} (${Math.round(file.size / 1024)} KB)` : "Attach a PDF, slides, or photo (up to 3 MB)"}</span>
      <input type="file" className="hidden" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
    </label>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    <Button className="w-full py-3" disabled={!title.trim() || busy} onClick={() => void post()}>{busy ? "Posting…" : "Post"}</Button>
  </Sheet>;
}

export function NotesList({ classId, notes, canDelete = false, onDeleted }: { classId: string; notes: Note[]; canDelete?: boolean; onDeleted?: () => void }) {
  const [opening, setOpening] = useState("");
  if (!notes.length) return <div className="rounded-2xl bg-surface"><Empty icon={<FileText className="h-6 w-6" />} title="No notes yet" text={canDelete ? "Post lecture notes, slides, or homework for your students." : "Your professor hasn't posted anything yet."} /></div>;
  const open = async (note: Note) => {
    setOpening(note.id);
    try {
      const file = await api<{ name: string; type: string; data: string }>(`classes/${classId}/files/${note.id}`);
      await saveFile(file.name, file.type, file.data);
    } finally {
      setOpening("");
    }
  };
  return <Section title="Notes & files">
    {notes.map((note) => <div key={note.id} className="border-b border-line px-4 py-3 last:border-b-0">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium">{note.title}</p>
          <p className="text-xs text-muted">{note.author} · {new Date(note.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</p>
        </div>
        {canDelete && <button type="button" aria-label={`Delete ${note.title}`} onClick={() => { if (confirm(`Delete "${note.title}"?`)) void api(`classes/${classId}/notes/${note.id}`, { method: "DELETE" }).then(() => onDeleted?.()); }} className="rounded-full p-1.5 text-muted"><Trash2 className="h-4 w-4" /></button>}
      </div>
      {note.body && <p className="mt-1.5 whitespace-pre-wrap text-sm">{note.body}</p>}
      {note.file && <button type="button" onClick={() => void open(note)} className="mt-2 flex items-center gap-2 rounded-xl bg-accent-soft px-3 py-2 text-sm font-medium text-accent"><Paperclip className="h-4 w-4" /> {opening === note.id ? "Opening…" : `${note.file.name} · ${Math.max(1, Math.round(note.file.size / 1024))} KB`}</button>}
    </div>)}
  </Section>;
}
