import { useState } from "react";
import { CalendarClock, GraduationCap, NotebookText, Plus } from "lucide-react";

import { colors, courseOf, newId, update, useData, type ClassMeeting, type Course, type Task } from "../store";
import { dayNames, relativeDay, shortDays, todayISO } from "../dates";
import { periodTimes } from "../unipa";
import { Button, Empty, Field, inputClass, Row, Screen, Section, Sheet } from "../ui";

type Tab = "deadlines" | "classes" | "courses";

export function Plan() {
  const data = useData();
  const [tab, setTab] = useState<Tab>("deadlines");
  const [editTask, setEditTask] = useState<Partial<Task> | null>(null);
  const [editClass, setEditClass] = useState<Partial<ClassMeeting> | null>(null);
  const [editCourse, setEditCourse] = useState<Partial<Course> | null>(null);
  const today = todayISO();

  const add = () => {
    if (tab !== "courses" && data.courses.length === 0) return setEditCourse({});
    if (tab === "deadlines") setEditTask({ kind: "assignment", due: today, priority: "Medium", courseId: data.courses[0]?.id });
    else if (tab === "classes") setEditClass({ day: 1, start: "08:30", end: "10:15", courseId: data.courses[0]?.id });
    else setEditCourse({});
  };

  const open = data.tasks.filter((task) => !task.done).sort((a, b) => a.due.localeCompare(b.due));
  const done = data.tasks.filter((task) => task.done).sort((a, b) => b.due.localeCompare(a.due)).slice(0, 10);
  const days = [1, 2, 3, 4, 5, 6, 0].filter((day) => data.classes.some((item) => item.day === day));

  return <Screen title="Plan" action={<button type="button" onClick={add} aria-label="Add" className="mb-1 rounded-full bg-accent p-2 text-white dark:text-[#05070f]"><Plus className="h-5 w-5" /></button>}>
    <div className="grid grid-cols-3 rounded-xl bg-surface-2 p-1 text-sm font-medium">
      {(["deadlines", "classes", "courses"] as const).map((value) => <button key={value} type="button" onClick={() => setTab(value)} className={`rounded-lg py-1.5 capitalize ${tab === value ? "bg-surface shadow-sm" : "text-muted"}`}>{value}</button>)}
    </div>

    {data.courses.length === 0 && <Empty icon={<NotebookText className="h-6 w-6" />} title="Add your first course" text="Tap + to add one, or paste your UNIPA timetable into the assistant and it will add everything for you." action={<Button onClick={() => setEditCourse({})}>Add a course</Button>} />}

    {data.courses.length > 0 && tab === "deadlines" && <>
      <Section title="To do">
        {open.length === 0 ? <Row><span className="text-muted">All caught up.</span></Row> : open.map((task) => <TaskRow key={task.id} task={task} today={today} onEdit={() => setEditTask(task)} />)}
      </Section>
      {done.length > 0 && <Section title="Done">{done.map((task) => <TaskRow key={task.id} task={task} today={today} onEdit={() => setEditTask(task)} />)}</Section>}
    </>}

    {data.courses.length > 0 && tab === "classes" && (days.length === 0
      ? <Empty icon={<CalendarClock className="h-6 w-6" />} title="No classes yet" text="Tap + to add a class time, or paste your UNIPA timetable into the assistant." />
      : days.map((day) => <Section key={day} title={dayNames[day]}>
        {data.classes.filter((item) => item.day === day).sort((a, b) => a.start.localeCompare(b.start)).map((item) => {
          const course = courseOf(data, item.courseId);
          return <Row key={item.id} onClick={() => setEditClass(item)}>
            <span className="h-9 w-1.5 shrink-0 rounded-full" style={{ background: course?.color }} />
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{course?.name}</span><span className="block text-sm text-muted">{course?.code}{item.room ? ` · ${item.room}` : ""}{item.teacher ? ` · ${item.teacher}` : ""}</span></span>
            <span className="text-sm tabular-nums text-muted">{item.start}–{item.end}</span>
          </Row>;
        })}
      </Section>))}

    {data.courses.length > 0 && tab === "courses" && <Section>
      {data.courses.map((course) => <Row key={course.id} onClick={() => setEditCourse(course)}>
        <span className="h-4 w-4 shrink-0 rounded-full" style={{ background: course.color }} />
        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{course.name}</span><span className="block text-sm text-muted">{course.code} · {data.classes.filter((item) => item.courseId === course.id).map((item) => shortDays[item.day]).join(", ") || "no classes"}</span></span>
      </Row>)}
    </Section>}

    {editTask && <TaskSheet initial={editTask} onClose={() => setEditTask(null)} />}
    {editClass && <ClassSheet initial={editClass} onClose={() => setEditClass(null)} />}
    {editCourse && <CourseSheet initial={editCourse} onClose={() => setEditCourse(null)} />}
  </Screen>;
}

function TaskRow({ task, today, onEdit }: { task: Task; today: string; onEdit: () => void }) {
  const data = useData();
  return <Row>
    {task.kind === "exam"
      ? <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent"><GraduationCap className="h-4 w-4" /></span>
      : <button type="button" aria-label={task.done ? "Mark not done" : "Mark done"} onClick={() => update((draft) => void (draft.tasks.find((item) => item.id === task.id)!.done = !task.done))} className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 ${task.done ? "border-ok bg-ok text-white" : "border-muted/50"}`}>{task.done ? "✓" : ""}</button>}
    <button type="button" onClick={onEdit} className="min-w-0 flex-1 text-left">
      <span className={`block truncate font-medium ${task.done ? "text-muted line-through" : ""}`}>{task.title}</span>
      <span className="block text-sm text-muted">{courseOf(data, task.courseId)?.code}{task.priority === "High" && !task.done ? " · high priority" : ""}</span>
    </button>
    <span className={`text-sm ${!task.done && task.due < today ? "font-semibold text-danger" : "text-muted"}`}>{relativeDay(task.due)}</span>
  </Row>;
}

function CourseSelect({ value, onChange }: { value?: string; onChange: (value: string) => void }) {
  const data = useData();
  return <select value={value} onChange={(event) => onChange(event.target.value)} className={inputClass}>
    {data.courses.map((course) => <option key={course.id} value={course.id}>{course.code} · {course.name}</option>)}
  </select>;
}

function TaskSheet({ initial, onClose }: { initial: Partial<Task>; onClose: () => void }) {
  const [task, setTask] = useState(initial);
  const isNew = !initial.id;
  const save = () => {
    if (!task.title?.trim() || !task.due || !task.courseId) return;
    update((draft) => {
      const value: Task = { id: task.id ?? newId(), courseId: task.courseId!, kind: task.kind ?? "assignment", title: task.title!.trim(), due: task.due!, priority: task.priority ?? "Medium", done: task.done ?? false, notes: task.notes ?? "" };
      draft.tasks = isNew ? [...draft.tasks, value] : draft.tasks.map((item) => (item.id === value.id ? value : item));
    });
    onClose();
  };
  return <Sheet title={isNew ? "New deadline" : "Edit deadline"} onClose={onClose}>
    <div className="grid grid-cols-2 rounded-xl bg-surface-2 p-1 text-sm font-medium">
      {(["assignment", "exam"] as const).map((kind) => <button key={kind} type="button" onClick={() => setTask({ ...task, kind })} className={`rounded-lg py-1.5 capitalize ${task.kind === kind ? "bg-surface shadow-sm" : "text-muted"}`}>{kind}</button>)}
    </div>
    <Field label="Title"><input autoFocus value={task.title ?? ""} onChange={(event) => setTask({ ...task, title: event.target.value })} placeholder="Essay draft" className={inputClass} /></Field>
    <Field label="Course"><CourseSelect value={task.courseId} onChange={(courseId) => setTask({ ...task, courseId })} /></Field>
    <div className="grid grid-cols-2 gap-3">
      <Field label="Due"><input type="date" value={task.due ?? ""} onChange={(event) => setTask({ ...task, due: event.target.value })} className={inputClass} /></Field>
      <Field label="Priority"><select value={task.priority} onChange={(event) => setTask({ ...task, priority: event.target.value as Task["priority"] })} className={inputClass}><option>Low</option><option>Medium</option><option>High</option></select></Field>
    </div>
    <Field label="Notes"><textarea value={task.notes ?? ""} onChange={(event) => setTask({ ...task, notes: event.target.value })} rows={2} className={inputClass} /></Field>
    <Button onClick={save} className="w-full py-3" disabled={!task.title?.trim()}>Save</Button>
    {!isNew && <Button kind="danger" className="w-full" onClick={() => { if (confirm(`Delete "${initial.title}"?`)) { update((draft) => void (draft.tasks = draft.tasks.filter((item) => item.id !== initial.id))); onClose(); } }}>Delete</Button>}
  </Sheet>;
}

function ClassSheet({ initial, onClose }: { initial: Partial<ClassMeeting>; onClose: () => void }) {
  const [meeting, setMeeting] = useState(initial);
  const isNew = !initial.id;
  const valid = meeting.courseId && meeting.start && meeting.end && meeting.end > meeting.start;
  const save = () => {
    if (!valid) return;
    update((draft) => {
      const value: ClassMeeting = { id: meeting.id ?? newId(), courseId: meeting.courseId!, day: meeting.day ?? 1, start: meeting.start!, end: meeting.end!, room: meeting.room ?? "", teacher: meeting.teacher ?? "" };
      draft.classes = isNew ? [...draft.classes, value] : draft.classes.map((item) => (item.id === value.id ? value : item));
    });
    onClose();
  };
  return <Sheet title={isNew ? "New class" : "Edit class"} onClose={onClose}>
    <Field label="Course"><CourseSelect value={meeting.courseId} onChange={(courseId) => setMeeting({ ...meeting, courseId })} /></Field>
    <Field label="Day"><select value={meeting.day} onChange={(event) => setMeeting({ ...meeting, day: Number(event.target.value) })} className={inputClass}>{dayNames.map((name, index) => <option key={name} value={index}>{name}</option>)}</select></Field>
    <div className="grid grid-cols-2 gap-3">
      <Field label="Starts"><input type="time" value={meeting.start ?? ""} onChange={(event) => setMeeting({ ...meeting, start: event.target.value })} className={inputClass} /></Field>
      <Field label="Ends"><input type="time" value={meeting.end ?? ""} onChange={(event) => setMeeting({ ...meeting, end: event.target.value })} className={inputClass} /></Field>
    </div>
    <PeriodButtons onPick={(start, end) => setMeeting({ ...meeting, start, end })} />
    <div className="grid grid-cols-2 gap-3">
      <Field label="Room"><input value={meeting.room ?? ""} onChange={(event) => setMeeting({ ...meeting, room: event.target.value })} placeholder="C201" className={inputClass} /></Field>
      <Field label="Teacher"><input value={meeting.teacher ?? ""} onChange={(event) => setMeeting({ ...meeting, teacher: event.target.value })} className={inputClass} /></Field>
    </div>
    <Button onClick={save} disabled={!valid} className="w-full py-3">Save</Button>
    {!isNew && <Button kind="danger" className="w-full" onClick={() => { if (confirm("Remove this class time?")) { update((draft) => void (draft.classes = draft.classes.filter((item) => item.id !== initial.id))); onClose(); } }}>Remove class</Button>}
  </Sheet>;
}

/** One tap fills in a period's start and end time (YGU or iCLA, from Settings). */
function PeriodButtons({ onPick }: { onPick: (start: string, end: string) => void }) {
  const profile = useData().settings.periodProfile === "icla" ? "icla" : "ygu";
  return <div>
    <p className="mb-1 px-1 text-[13px] font-medium text-muted">Or pick a period ({profile === "icla" ? "iCLA" : "YGU"})</p>
    <div className="grid grid-cols-5 gap-1.5">{periodTimes[profile].map(([start, end], index) => <button key={start} type="button" onClick={() => onPick(start, end)} className="rounded-xl bg-surface-2 py-2 text-sm font-semibold">{index + 1}限</button>)}</div>
  </div>;
}

function CourseSheet({ initial, onClose }: { initial: Partial<Course>; onClose: () => void }) {
  const data = useData();
  const [course, setCourse] = useState<Partial<Course>>({ color: colors[data.courses.length % colors.length], ...initial });
  const isNew = !initial.id;
  const save = () => {
    if (!course.name?.trim() || !course.code?.trim()) return;
    update((draft) => {
      const value: Course = { id: course.id ?? newId(), code: course.code!.trim(), name: course.name!.trim(), color: course.color ?? colors[0], notes: course.notes ?? "" };
      draft.courses = isNew ? [...draft.courses, value] : draft.courses.map((item) => (item.id === value.id ? value : item));
    });
    onClose();
  };
  return <Sheet title={isNew ? "New course" : "Edit course"} onClose={onClose}>
    <Field label="Course name"><input autoFocus value={course.name ?? ""} onChange={(event) => setCourse({ ...course, name: event.target.value })} placeholder="Academic Writing" className={inputClass} /></Field>
    <Field label="Code"><input value={course.code ?? ""} onChange={(event) => setCourse({ ...course, code: event.target.value })} placeholder="ENG210" autoCapitalize="characters" className={inputClass} /></Field>
    <Field label="Color"><div className="flex gap-2">{colors.map((color) => <button key={color} type="button" aria-label={`Color ${color}`} onClick={() => setCourse({ ...course, color })} className={`h-9 w-9 rounded-full ${course.color === color ? "ring-2 ring-ink ring-offset-2 ring-offset-bg" : ""}`} style={{ background: color }} />)}</div></Field>
    <Button onClick={save} disabled={!course.name?.trim() || !course.code?.trim()} className="w-full py-3">Save</Button>
    {!isNew && <Button kind="danger" className="w-full" onClick={() => { if (confirm(`Delete ${initial.code} and its classes and deadlines?`)) { update((draft) => { draft.courses = draft.courses.filter((item) => item.id !== initial.id); draft.classes = draft.classes.filter((item) => item.courseId !== initial.id); draft.tasks = draft.tasks.filter((item) => item.courseId !== initial.id); draft.sessions = draft.sessions.filter((item) => item.courseId !== initial.id); }); onClose(); } }}>Delete course</Button>}
  </Sheet>;
}
