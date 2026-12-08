import { useEffect, useState } from "react";
import { BookOpen, Check, ChevronRight, GraduationCap, Settings as SettingsIcon, Share, Sparkles } from "lucide-react";

import { courseOf, update, useData, type Task } from "../store";
import { dayNames, relativeDay, timeOf, todayISO } from "../dates";
import { Empty, Row, Screen, Section, Toast } from "../ui";
import { SchoolClassesCard } from "./SchoolClass";

const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export function Today({ onAsk, onSettings, onPlan, onOpenClass }: { onAsk: () => void; onSettings: () => void; onPlan: () => void; onOpenClass?: (classId: string) => void }) {
  const data = useData();
  const [undo, setUndo] = useState<Task | null>(null);
  const [installed] = useState(isStandalone);
  const now = new Date();
  const today = todayISO(now);
  const hour = now.getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const firstName = data.settings.name.split(" ")[0];

  const classes = data.classes.filter((item) => item.day === now.getDay()).sort((a, b) => a.start.localeCompare(b.start));
  const tasks = data.tasks.filter((task) => !task.done).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 10);
  const sessions = data.sessions.filter((session) => !session.done && session.at.slice(0, 10) >= today).sort((a, b) => a.at.localeCompare(b.at)).slice(0, 5);
  const nowTime = `${String(hour).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(null), 4000);
    return () => window.clearTimeout(timer);
  }, [undo]);

  function complete(task: Task) {
    update((draft) => void (draft.tasks.find((item) => item.id === task.id)!.done = true));
    setUndo(task);
  }

  return <Screen title="Today" action={<button type="button" onClick={onSettings} aria-label="Settings" className="mb-1 rounded-full bg-surface p-2 text-muted"><SettingsIcon className="h-5 w-5" /></button>}>
    <div className="px-2">
      <p className="text-xl font-semibold">{greeting}{firstName ? `, ${firstName}` : ""}</p>
      <p className="text-muted">{dayNames[now.getDay()]}, {now.toLocaleDateString(undefined, { month: "long", day: "numeric" })}</p>
    </div>

    {!installed && <div className="flex items-start gap-3 rounded-2xl bg-accent-soft p-4 text-sm">
      <Share className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
      <p><span className="font-semibold">Install StudyOS:</span> tap the Share button in Safari, then <span className="font-semibold">Add to Home Screen</span>. It then opens like a normal app, even offline.</p>
    </div>}

    <button type="button" onClick={onAsk} className="flex w-full items-center gap-3 rounded-2xl bg-accent p-4 text-left text-white shadow-lg shadow-accent/20 active:scale-[0.99] dark:text-[#05070f]">
      <Sparkles className="h-6 w-6 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">Ask your study assistant</span>
        <span className="block text-sm opacity-85">Plan my week · add homework · paste UNIPA</span>
      </span>
      <ChevronRight className="h-5 w-5" />
    </button>

    <Section title="Classes today">
      {classes.length === 0
        ? <Row><span className="text-muted">{data.courses.length ? "No classes today 🎉" : "No classes yet. Ask the assistant to import your UNIPA timetable."}</span></Row>
        : classes.map((item) => {
          const course = courseOf(data, item.courseId);
          const live = nowTime >= item.start && nowTime < item.end;
          return <Row key={item.id}>
            <span className="h-10 w-1.5 shrink-0 rounded-full" style={{ background: course?.color ?? "var(--accent)" }} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{course?.name ?? "Class"}</span>
              <span className="block text-sm text-muted">{course?.code}{item.room ? ` · ${item.room}` : ""}{live ? " · now" : ""}</span>
            </span>
            <span className="text-right text-sm tabular-nums text-muted">{item.start}<br />{item.end}</span>
          </Row>;
        })}
    </Section>

    <Section title="Coming up" action={<button type="button" onClick={onPlan} className="text-sm font-medium text-accent">All</button>}>
      {tasks.length === 0
        ? <Empty icon={<Check className="h-6 w-6" />} title="Nothing due" text="Enjoy the breathing room. Add homework in Plan or just tell the assistant." />
        : tasks.map((task) => {
          const late = task.due < today;
          return <Row key={task.id}>
            {task.kind === "exam"
              ? <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent"><GraduationCap className="h-4 w-4" /></span>
              : <button type="button" onClick={() => complete(task)} aria-label={`Mark ${task.title} done`} className="h-7 w-7 shrink-0 rounded-full border-2 border-muted/50 active:bg-accent-soft" />}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{task.title}</span>
              <span className="block text-sm text-muted">{task.kind === "exam" ? "Exam" : "Assignment"} · {courseOf(data, task.courseId)?.code}</span>
            </span>
            <span className={`text-sm ${late ? "font-semibold text-danger" : task.due === today ? "font-semibold" : "text-muted"}`}>{relativeDay(task.due, now)}</span>
          </Row>;
        })}
    </Section>

    {onOpenClass && <SchoolClassesCard onOpen={onOpenClass} />}

    {sessions.length > 0 && <Section title="Study sessions">
      {sessions.map((session) => <Row key={session.id}>
        <BookOpen className="h-5 w-5 shrink-0 text-accent" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{session.title}</span>
          <span className="block text-sm text-muted">{relativeDay(session.at, now)} · {timeOf(session.at)} · {session.minutes} min</span>
        </span>
      </Row>)}
    </Section>}

    {undo && <Toast text={`Done: ${undo.title}`} action="Undo" onAction={() => {
      update((draft) => void (draft.tasks.find((item) => item.id === undo.id)!.done = false));
      setUndo(null);
    }} />}
  </Screen>;
}
