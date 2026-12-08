import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, GraduationCap, LogOut, Plus } from "lucide-react";

import { api } from "../social";
import { Button, Field, inputClass, Row, Section, Sheet } from "../ui";
import { NotesList, type Note } from "./Teach";

type Enrolled = { id: string; name: string; teacherName: string };

/** Student side: "School classes" on Today. */
export function SchoolClassesCard({ onOpen }: { onOpen: (classId: string) => void }) {
  const [classes, setClasses] = useState<Enrolled[] | null>(null);
  const [joining, setJoining] = useState(false);
  const load = useCallback(async () => {
    try {
      setClasses((await api<{ enrolled: Enrolled[] }>("classes")).enrolled);
    } catch {
      setClasses([]);
    }
  }, []);
  useEffect(() => {
    const first = window.setTimeout(load, 0);
    return () => window.clearTimeout(first);
  }, [load]);

  return <Section title="School classes" action={<button type="button" onClick={() => setJoining(true)} className="flex items-center gap-1 text-sm font-medium text-accent"><Plus className="h-4 w-4" /> Join</button>}>
    {classes && classes.length === 0 && <Row onClick={() => setJoining(true)}><GraduationCap className="h-5 w-5 text-accent" /><span className="flex-1 text-sm text-muted">Got a class code from your professor? Join to see notes and your attendance.</span></Row>}
    {classes?.map((item) => <Row key={item.id} onClick={() => onOpen(item.id)}>
      <GraduationCap className="h-5 w-5 text-accent" />
      <span className="min-w-0 flex-1"><span className="block truncate font-medium">{item.name}</span><span className="block text-sm text-muted">{item.teacherName}</span></span>
    </Row>)}
    {joining && <JoinClassSheet onClose={() => setJoining(false)} onJoined={(id) => { setJoining(false); void load(); onOpen(id); }} />}
  </Section>;
}

function JoinClassSheet({ onClose, onJoined }: { onClose: () => void; onJoined: (id: string) => void }) {
  const [code, setCode] = useState("");
  const [studentNo, setStudentNo] = useState("");
  const [error, setError] = useState("");
  return <Sheet title="Join a class" onClose={onClose}>
    <Field label="Class code from your professor"><input autoFocus value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} placeholder="ABC123" maxLength={8} autoCapitalize="characters" autoCorrect="off" className={`${inputClass} text-center text-2xl font-bold tracking-[0.3em]`} /></Field>
    <Field label="Student number (optional)"><input value={studentNo} onChange={(event) => setStudentNo(event.target.value)} placeholder="S1234" className={inputClass} /></Field>
    <p className="text-xs text-muted">Your professor will see your name and, if you added one in Settings, your profile photo, so they can take attendance.</p>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    <Button className="w-full py-3" disabled={code.trim().length < 6} onClick={() => void api<{ id: string }>("classes/join", { method: "POST", body: { code, studentNo } }).then((joined) => onJoined(joined.id)).catch((failure: Error) => setError(failure.message))}>Join class</Button>
  </Sheet>;
}

export function SchoolClass({ classId, onBack }: { classId: string; onBack: () => void }) {
  const [data, setData] = useState<{ class: { name: string; teacherName: string }; notes: Note[] } | null>(null);
  const [mine, setMine] = useState<Array<{ date: string; title: string; status: string }>>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    Promise.all([api<{ class: { name: string; teacherName: string }; notes: Note[] }>(`classes/${classId}/notes`), api<{ mine: typeof mine }>(`classes/${classId}/attendance`)])
      .then(([notes, attendance]) => { setData(notes); setMine(attendance.mine ?? []); })
      .catch((failure: Error) => setError(failure.message));
  }, [classId]);
  const present = mine.filter((entry) => entry.status === "present").length;
  return <div className="tabbar-space mx-auto min-h-full max-w-xl">
    <header className="safe-top sticky top-0 z-20 flex items-center gap-2 bg-bg/90 px-3 pb-2 backdrop-blur-xl">
      <button type="button" onClick={onBack} aria-label="Back" className="mt-2 rounded-full p-1.5 text-accent"><ArrowLeft className="h-6 w-6" /></button>
      <div className="mt-2 min-w-0 flex-1"><p className="truncate font-semibold">{data?.class.name ?? "Class"}</p><p className="text-xs text-muted">{data?.class.teacherName}</p></div>
    </header>
    <div className="space-y-4 px-4">
      {error && <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
      {data && <NotesList classId={classId} notes={data.notes} />}
      <Section title={`My attendance${mine.length ? ` · ${present}/${mine.length} present` : ""}`}>
        {mine.length === 0 ? <Row><span className="text-sm text-muted">No attendance taken yet.</span></Row>
          : mine.map((entry) => <Row key={entry.date + entry.title}>
            <span className="min-w-0 flex-1 truncate">{entry.title}</span>
            <span className={`text-sm font-medium ${entry.status === "present" ? "text-ok" : entry.status === "absent" ? "text-danger" : entry.status === "late" ? "text-amber-500" : "text-muted"}`}>{entry.status}</span>
          </Row>)}
      </Section>
      <Button kind="danger" className="w-full" onClick={() => { if (confirm("Leave this class?")) void api(`classes/${classId}/leave`, { method: "POST" }).then(onBack); }}><LogOut className="h-4 w-4" /> Leave class</Button>
    </div>
  </div>;
}
