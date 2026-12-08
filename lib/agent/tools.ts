import "server-only";

import { randomUUID } from "node:crypto";
import { z } from "zod";

import { sanitizeSchema, type AgentAttachment, type AgentToolSpec } from "@/lib/ai/tool-calling";
import { importedCourseSchema, insertCourses } from "@/lib/course-import";
import {
  db,
  getAssignments,
  getCourseMeetings,
  getCourses,
  getDocumentNotes,
  getDocuments,
  getDocumentTopics,
  getExams,
  getSettings,
  getStudySessions,
} from "@/lib/db";
import { buildStudyPlan, normalizeStudySettings } from "@/lib/scheduler";
import { parseCourseRows, periodTimes } from "@/lib/unipa";

/**
 * read: no side effects. write: changes data, runs immediately.
 * destructive: deletes data; the runner pauses and asks the student to approve first.
 */
export type ToolRisk = "read" | "write" | "destructive";

export type ToolContext = { attachments: AgentAttachment[] };

type ToolDefinition<S extends z.ZodType> = {
  name: string;
  label: string;
  description: string;
  risk: ToolRisk;
  schema: S;
  run: (args: z.infer<S>, context: ToolContext) => unknown | Promise<unknown>;
  /** Plain-language description of what an approval would allow (destructive tools). */
  describe?: (args: z.infer<S>) => string;
};

function defineTool<S extends z.ZodType>(definition: ToolDefinition<S>) {
  return definition as unknown as ToolDefinition<z.ZodType>;
}

const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const id = (what: string) => z.string().min(1).describe(`${what} ID from a list_* tool. Never invent IDs.`);
const time = z.string().regex(/^\d{2}:\d{2}$/).describe("24-hour HH:MM");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}/).describe("YYYY-MM-DD");
const dayOfWeek = z.number().int().min(0).max(6).describe("0 Sunday, 1 Monday ... 6 Saturday");

class ToolError extends Error {}

function courseLabel(courseId: string) {
  const course = db.prepare("SELECT code, name FROM courses WHERE id = ?").get(courseId) as { code: string; name: string } | undefined;
  return course ? `${course.code} · ${course.name}` : "unknown course";
}

function requireCourse(courseId: string) {
  if (!db.prepare("SELECT 1 FROM courses WHERE id = ?").get(courseId)) {
    throw new ToolError(`No course has ID ${courseId}. Call list_courses to find the right ID.`);
  }
}

function requireRow<T>(table: "course_meetings" | "assignments" | "exams" | "study_sessions" | "documents" | "courses", rowId: string): T {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(rowId) as T | undefined;
  if (!row) throw new ToolError(`Nothing found in ${table.replace("_", " ")} with ID ${rowId}. List the items again to get a current ID.`);
  return row;
}

function todayInTimeZone(timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return parts;
}

function addDays(isoDate: string, amount: number) {
  const [year, month, day] = isoDate.split("-").map(Number);
  const result = new Date(Date.UTC(year, month - 1, day + amount));
  return result.toISOString().slice(0, 10);
}

function deadlineRows(includeCompleted: boolean) {
  const courses = new Map(getCourses().map((course) => [course.id, course]));
  return [
    ...getExams().map((exam) => ({ kind: "exam", id: exam.id, title: exam.title, dueDate: exam.date, course: courses.get(exam.course_id)?.code ?? "?", courseId: exam.course_id, notes: exam.notes, completed: false })),
    ...getAssignments().filter((assignment) => includeCompleted || !assignment.is_completed).map((assignment) => ({
      kind: "assignment", id: assignment.id, title: assignment.title, dueDate: assignment.due_date, course: courses.get(assignment.course_id)?.code ?? "?", courseId: assignment.course_id,
      priority: assignment.priority, notes: assignment.notes, completed: Boolean(assignment.is_completed),
    })),
  ].sort((left, right) => left.dueDate.localeCompare(right.dueDate));
}

function searchText(text: string, query: string, limit: number) {
  const keywords = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [])];
  if (!keywords.length) return [];
  return text
    .split(/(?<=[.!?。])\s+|\n+/)
    .map((passage, index) => ({ passage: passage.trim(), index }))
    .filter(({ passage }) => passage.length > 25)
    .map(({ passage, index }) => ({ passage, index, score: keywords.reduce((score, keyword) => score + (passage.toLowerCase().includes(keyword) ? 1 : 0), 0) }))
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .slice(0, limit)
    .map(({ passage }) => passage.slice(0, 600));
}

const tools = [
  // ---------- Overview ----------
  defineTool({
    name: "get_workspace_snapshot",
    label: "Reviewing your workspace",
    description: "Overview of the student's StudyOS: today's date, today's classes, deadlines in the next 14 days, upcoming study sessions, study preferences, and counts. Call this first when you need context.",
    risk: "read",
    schema: z.object({}),
    run: () => {
      const settings = getSettings();
      const timeZone = settings.timezone || "Asia/Tokyo";
      const today = todayInTimeZone(timeZone);
      const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
      const courses = getCourses();
      const codes = new Map(courses.map((course) => [course.id, course.code]));
      const horizon = addDays(today, 14);
      return {
        today, weekday: days[weekday], timeZone,
        counts: { courses: courses.length, documents: getDocuments().length, openAssignments: getAssignments().filter((item) => !item.is_completed).length, exams: getExams().length },
        todaysClasses: getCourseMeetings().filter((meeting) => meeting.day_of_week === weekday).map((meeting) => ({ course: codes.get(meeting.course_id), start: meeting.start_time, end: meeting.end_time, location: meeting.location })),
        overdue: deadlineRows(false).filter((item) => item.dueDate.slice(0, 10) < today && item.kind === "assignment"),
        upcomingDeadlines: deadlineRows(false).filter((item) => item.dueDate.slice(0, 10) >= today && item.dueDate.slice(0, 10) <= horizon),
        upcomingStudySessions: getStudySessions().filter((session) => session.status !== "completed").slice(0, 8).map((session) => ({ id: session.id, title: session.title, course: codes.get(session.course_id), at: session.scheduled_at, minutes: session.duration_minutes })),
        preferences: { studyDays: settings.study_days, startHour: settings.start_hour, endHour: settings.end_hour, revisionMinutes: settings.revision_minutes },
      };
    },
  }),

  // ---------- Courses ----------
  defineTool({
    name: "list_courses",
    label: "Looking up courses",
    description: "List all courses with IDs, codes, names, descriptions, and weekly class meetings.",
    risk: "read",
    schema: z.object({}),
    run: () => {
      const meetings = getCourseMeetings();
      return getCourses().map((course) => ({
        id: course.id, code: course.code, name: course.name, description: course.description,
        meetings: meetings.filter((meeting) => meeting.course_id === course.id).map((meeting) => ({ meetingId: meeting.id, day: days[meeting.day_of_week], start: meeting.start_time, end: meeting.end_time, location: meeting.location, instructor: meeting.instructor })),
      }));
    },
  }),
  defineTool({
    name: "create_course",
    label: "Adding a course",
    description: "Create a course. Optionally include weekly class meetings.",
    risk: "write",
    schema: importedCourseSchema,
    run: (args) => {
      const result = insertCourses([args]);
      if (!result.imported.length) throw new ToolError(`A course named "${args.name}" with code ${args.code} already exists.`);
      return { created: result.imported[0] };
    },
  }),
  defineTool({
    name: "update_course",
    label: "Updating a course",
    description: "Change a course's name, code, description, or color. Only include fields to change.",
    risk: "write",
    schema: z.object({ courseId: id("Course"), name: z.string().trim().min(1).max(160).optional(), code: z.string().trim().min(1).max(80).optional(), description: z.string().max(800).optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional() }),
    run: (args) => {
      const course = requireRow<{ name: string; code: string; description: string; color: string }>("courses", args.courseId);
      db.prepare("UPDATE courses SET name = ?, code = ?, description = ?, color = ?, updated_at = datetime('now') WHERE id = ?")
        .run(args.name ?? course.name, args.code ?? course.code, args.description ?? course.description, args.color ?? course.color, args.courseId);
      return { updated: courseLabel(args.courseId) };
    },
  }),
  defineTool({
    name: "delete_course",
    label: "Deleting a course",
    description: "Delete a course and everything attached to it (classes, deadlines, sessions, PDFs). The student is asked to approve.",
    risk: "destructive",
    schema: z.object({ courseId: id("Course") }),
    describe: (args) => `Delete the course ${courseLabel(args.courseId)} and all of its classes, deadlines, study sessions, and documents.`,
    run: (args) => {
      const label = courseLabel(args.courseId);
      requireCourse(args.courseId);
      db.prepare("DELETE FROM courses WHERE id = ?").run(args.courseId);
      return { deleted: label };
    },
  }),

  // ---------- Timetable ----------
  defineTool({
    name: "add_class_meeting",
    label: "Adding a class to your timetable",
    description: "Add a weekly class meeting for a course.",
    risk: "write",
    schema: z.object({ courseId: id("Course"), dayOfWeek, startTime: time, endTime: time, location: z.string().max(160).optional(), instructor: z.string().max(160).optional() }),
    run: (args) => {
      requireCourse(args.courseId);
      if (args.endTime <= args.startTime) throw new ToolError("End time must be after start time.");
      const meetingId = randomUUID();
      db.prepare(`INSERT INTO course_meetings (id, course_id, day_of_week, start_time, end_time, location, instructor, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`)
        .run(meetingId, args.courseId, args.dayOfWeek, args.startTime, args.endTime, args.location ?? "", args.instructor ?? "");
      return { added: { meetingId, course: courseLabel(args.courseId), day: days[args.dayOfWeek], start: args.startTime, end: args.endTime } };
    },
  }),
  defineTool({
    name: "update_class_meeting",
    label: "Moving a class",
    description: "Change the day, time, room, or instructor of an existing class meeting. Only include fields to change.",
    risk: "write",
    schema: z.object({ meetingId: id("Meeting"), dayOfWeek: dayOfWeek.optional(), startTime: time.optional(), endTime: time.optional(), location: z.string().max(160).optional(), instructor: z.string().max(160).optional() }),
    run: (args) => {
      const meeting = requireRow<{ course_id: string; day_of_week: number; start_time: string; end_time: string; location: string; instructor: string }>("course_meetings", args.meetingId);
      const next = { day: args.dayOfWeek ?? meeting.day_of_week, start: args.startTime ?? meeting.start_time, end: args.endTime ?? meeting.end_time };
      if (next.end <= next.start) throw new ToolError("End time must be after start time.");
      db.prepare("UPDATE course_meetings SET day_of_week = ?, start_time = ?, end_time = ?, location = ?, instructor = ?, updated_at = datetime('now') WHERE id = ?")
        .run(next.day, next.start, next.end, args.location ?? meeting.location, args.instructor ?? meeting.instructor, args.meetingId);
      return { updated: { course: courseLabel(meeting.course_id), day: days[next.day], start: next.start, end: next.end } };
    },
  }),
  defineTool({
    name: "delete_class_meeting",
    label: "Removing a class",
    description: "Remove one weekly class meeting. The student is asked to approve.",
    risk: "destructive",
    schema: z.object({ meetingId: id("Meeting") }),
    describe: (args) => {
      const meeting = db.prepare("SELECT * FROM course_meetings WHERE id = ?").get(args.meetingId) as { course_id: string; day_of_week: number; start_time: string; end_time: string } | undefined;
      return meeting ? `Remove ${courseLabel(meeting.course_id)} on ${days[meeting.day_of_week]} ${meeting.start_time}–${meeting.end_time} from the timetable.` : "Remove a class meeting that no longer exists.";
    },
    run: (args) => {
      requireRow("course_meetings", args.meetingId);
      db.prepare("DELETE FROM course_meetings WHERE id = ?").run(args.meetingId);
      return { deleted: args.meetingId };
    },
  }),

  // ---------- Deadlines ----------
  defineTool({
    name: "list_deadlines",
    label: "Checking deadlines",
    description: "List exams and assignments with IDs, sorted by date.",
    risk: "read",
    schema: z.object({ includeCompleted: z.boolean().optional(), courseId: z.string().optional().describe("Only this course") }),
    run: (args) => deadlineRows(Boolean(args.includeCompleted)).filter((item) => !args.courseId || item.courseId === args.courseId),
  }),
  defineTool({
    name: "create_assignment",
    label: "Adding an assignment",
    description: "Add an assignment deadline to a course.",
    risk: "write",
    schema: z.object({ courseId: id("Course"), title: z.string().trim().min(1).max(200), dueDate: date, priority: z.enum(["Low", "Medium", "High"]).optional(), notes: z.string().max(2000).optional() }),
    run: (args) => {
      requireCourse(args.courseId);
      const assignmentId = randomUUID();
      db.prepare(`INSERT INTO assignments (id, course_id, title, due_date, priority, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`)
        .run(assignmentId, args.courseId, args.title, args.dueDate.slice(0, 10), args.priority ?? "Medium", args.notes ?? "");
      return { created: { assignmentId, title: args.title, dueDate: args.dueDate.slice(0, 10), course: courseLabel(args.courseId) } };
    },
  }),
  defineTool({
    name: "update_assignment",
    label: "Updating an assignment",
    description: "Change an assignment, or mark it completed / not completed. Only include fields to change.",
    risk: "write",
    schema: z.object({ assignmentId: id("Assignment"), title: z.string().trim().min(1).max(200).optional(), dueDate: date.optional(), priority: z.enum(["Low", "Medium", "High"]).optional(), notes: z.string().max(2000).optional(), completed: z.boolean().optional(), courseId: z.string().optional() }),
    run: (args) => {
      const row = requireRow<{ course_id: string; title: string; due_date: string; priority: string; notes: string; is_completed: number }>("assignments", args.assignmentId);
      if (args.courseId) requireCourse(args.courseId);
      db.prepare("UPDATE assignments SET course_id = ?, title = ?, due_date = ?, priority = ?, notes = ?, is_completed = ?, updated_at = datetime('now') WHERE id = ?")
        .run(args.courseId ?? row.course_id, args.title ?? row.title, args.dueDate?.slice(0, 10) ?? row.due_date, args.priority ?? row.priority, args.notes ?? row.notes, args.completed === undefined ? row.is_completed : Number(args.completed), args.assignmentId);
      return { updated: args.title ?? row.title };
    },
  }),
  defineTool({
    name: "delete_assignment",
    label: "Deleting an assignment",
    description: "Delete an assignment. The student is asked to approve. To finish an assignment use update_assignment with completed=true instead.",
    risk: "destructive",
    schema: z.object({ assignmentId: id("Assignment") }),
    describe: (args) => {
      const row = db.prepare("SELECT title, due_date FROM assignments WHERE id = ?").get(args.assignmentId) as { title: string; due_date: string } | undefined;
      return row ? `Delete the assignment "${row.title}" (due ${row.due_date}).` : "Delete an assignment that no longer exists.";
    },
    run: (args) => {
      requireRow("assignments", args.assignmentId);
      db.prepare("DELETE FROM assignments WHERE id = ?").run(args.assignmentId);
      return { deleted: args.assignmentId };
    },
  }),
  defineTool({
    name: "create_exam",
    label: "Adding an exam",
    description: "Add an exam date to a course.",
    risk: "write",
    schema: z.object({ courseId: id("Course"), title: z.string().trim().min(1).max(200), date, notes: z.string().max(2000).optional() }),
    run: (args) => {
      requireCourse(args.courseId);
      const examId = randomUUID();
      db.prepare(`INSERT INTO exams (id, course_id, title, date, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))`)
        .run(examId, args.courseId, args.title, args.date.slice(0, 10), args.notes ?? "");
      return { created: { examId, title: args.title, date: args.date.slice(0, 10), course: courseLabel(args.courseId) } };
    },
  }),
  defineTool({
    name: "update_exam",
    label: "Updating an exam",
    description: "Change an exam's title, date, notes, or course. Only include fields to change.",
    risk: "write",
    schema: z.object({ examId: id("Exam"), title: z.string().trim().min(1).max(200).optional(), date: date.optional(), notes: z.string().max(2000).optional(), courseId: z.string().optional() }),
    run: (args) => {
      const row = requireRow<{ course_id: string; title: string; date: string; notes: string }>("exams", args.examId);
      if (args.courseId) requireCourse(args.courseId);
      db.prepare("UPDATE exams SET course_id = ?, title = ?, date = ?, notes = ?, updated_at = datetime('now') WHERE id = ?")
        .run(args.courseId ?? row.course_id, args.title ?? row.title, args.date?.slice(0, 10) ?? row.date, args.notes ?? row.notes, args.examId);
      return { updated: args.title ?? row.title };
    },
  }),
  defineTool({
    name: "delete_exam",
    label: "Deleting an exam",
    description: "Delete an exam. The student is asked to approve.",
    risk: "destructive",
    schema: z.object({ examId: id("Exam") }),
    describe: (args) => {
      const row = db.prepare("SELECT title, date FROM exams WHERE id = ?").get(args.examId) as { title: string; date: string } | undefined;
      return row ? `Delete the exam "${row.title}" on ${row.date}.` : "Delete an exam that no longer exists.";
    },
    run: (args) => {
      requireRow("exams", args.examId);
      db.prepare("DELETE FROM exams WHERE id = ?").run(args.examId);
      return { deleted: args.examId };
    },
  }),

  // ---------- Study planning ----------
  defineTool({
    name: "analyze_workload",
    label: "Analyzing your workload",
    description: "Run the deadline-based planner: available study minutes vs. needed minutes, overload warning, and suggested sessions. Use before scheduling a study plan. recoveryMode compresses the plan when the student is behind.",
    risk: "read",
    schema: z.object({ recoveryMode: z.boolean().optional() }),
    run: (args) => {
      const settings = getSettings();
      return buildStudyPlan({
        courses: getCourses(), exams: getExams(), assignments: getAssignments(), sessions: getStudySessions(),
        settings: normalizeStudySettings({ study_days: settings.study_days, start_hour: Number(settings.start_hour || 9), end_hour: Number(settings.end_hour || 18), revision_minutes: Number(settings.revision_minutes || 45) }),
      }, Boolean(args.recoveryMode));
    },
  }),
  defineTool({
    name: "list_study_sessions",
    label: "Checking study sessions",
    description: "List study sessions with IDs. Filter by status (scheduled or completed).",
    risk: "read",
    schema: z.object({ status: z.enum(["scheduled", "completed"]).optional() }),
    run: (args) => {
      const codes = new Map(getCourses().map((course) => [course.id, course.code]));
      return getStudySessions().filter((session) => !args.status || (args.status === "completed" ? session.status === "completed" : session.status !== "completed"))
        .map((session) => ({ id: session.id, title: session.title, topic: session.topic, course: codes.get(session.course_id), scheduledAt: session.scheduled_at, minutes: session.duration_minutes, status: session.status, confidence: session.confidence, note: session.note }));
    },
  }),
  defineTool({
    name: "schedule_study_sessions",
    label: "Scheduling study sessions",
    description: "Put one or more study sessions on the student's calendar. Avoid their class times and stay inside their study hours.",
    risk: "write",
    schema: z.object({
      sessions: z.array(z.object({ courseId: id("Course"), title: z.string().trim().min(1).max(200), topic: z.string().trim().min(1).max(200), scheduledAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/).describe("Local start time YYYY-MM-DDTHH:MM"), durationMinutes: z.number().int().min(15).max(240) })).min(1).max(20),
    }),
    run: (args) => {
      args.sessions.forEach((session) => requireCourse(session.courseId));
      const insert = db.prepare(`INSERT INTO study_sessions (id, course_id, title, topic, scheduled_at, duration_minutes, status, confidence, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'scheduled', NULL, '', datetime('now'), datetime('now'))`);
      const created = db.transaction(() => args.sessions.map((session) => {
        const sessionId = randomUUID();
        insert.run(sessionId, session.courseId, session.title, session.topic, session.scheduledAt.slice(0, 16), session.durationMinutes);
        return { sessionId, title: session.title, at: session.scheduledAt.slice(0, 16) };
      }))();
      return { scheduled: created };
    },
  }),
  defineTool({
    name: "update_study_session",
    label: "Updating a study session",
    description: "Reschedule a study session, or mark it completed with a confidence rating (1-5) and reflection note.",
    risk: "write",
    schema: z.object({ sessionId: id("Study session"), scheduledAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/).optional(), durationMinutes: z.number().int().min(15).max(240).optional(), title: z.string().max(200).optional(), topic: z.string().max(200).optional(), completed: z.boolean().optional(), confidence: z.number().int().min(1).max(5).optional(), note: z.string().max(1000).optional() }),
    run: (args) => {
      const row = requireRow<{ title: string; topic: string; scheduled_at: string; duration_minutes: number; status: string; confidence: number | null; note: string | null }>("study_sessions", args.sessionId);
      db.prepare("UPDATE study_sessions SET title = ?, topic = ?, scheduled_at = ?, duration_minutes = ?, status = ?, confidence = ?, note = ?, updated_at = datetime('now') WHERE id = ?")
        .run(args.title ?? row.title, args.topic ?? row.topic, args.scheduledAt?.slice(0, 16) ?? row.scheduled_at, args.durationMinutes ?? row.duration_minutes, args.completed === undefined ? row.status : args.completed ? "completed" : "scheduled", args.confidence ?? row.confidence, args.note ?? row.note ?? "", args.sessionId);
      return { updated: args.title ?? row.title };
    },
  }),
  defineTool({
    name: "delete_study_session",
    label: "Removing a study session",
    description: "Remove a study session from the calendar. The student is asked to approve.",
    risk: "destructive",
    schema: z.object({ sessionId: id("Study session") }),
    describe: (args) => {
      const row = db.prepare("SELECT title, scheduled_at FROM study_sessions WHERE id = ?").get(args.sessionId) as { title: string; scheduled_at: string } | undefined;
      return row ? `Remove the study session "${row.title}" at ${row.scheduled_at.replace("T", " ")}.` : "Remove a study session that no longer exists.";
    },
    run: (args) => {
      requireRow("study_sessions", args.sessionId);
      db.prepare("DELETE FROM study_sessions WHERE id = ?").run(args.sessionId);
      return { deleted: args.sessionId };
    },
  }),
  defineTool({
    name: "update_study_preferences",
    label: "Updating study preferences",
    description: "Change the student's available study days, hours, revision block length, or timezone.",
    risk: "write",
    schema: z.object({ studyDays: z.array(z.enum(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"])).min(1).optional(), startHour: z.number().int().min(6).max(18).optional(), endHour: z.number().int().min(7).max(24).optional(), revisionMinutes: z.number().int().min(15).max(120).optional(), timezone: z.string().max(60).optional() }),
    run: (args) => {
      if (args.timezone) {
        try {
          new Intl.DateTimeFormat("en-US", { timeZone: args.timezone });
        } catch {
          throw new ToolError(`"${args.timezone}" is not a valid IANA time zone such as Asia/Tokyo.`);
        }
      }
      const current = getSettings();
      const normalized = normalizeStudySettings({
        study_days: args.studyDays?.join(",") ?? current.study_days,
        start_hour: args.startHour ?? Number(current.start_hour || 9),
        end_hour: args.endHour ?? Number(current.end_hour || 18),
        revision_minutes: args.revisionMinutes ?? Number(current.revision_minutes || 45),
      });
      const upsert = db.prepare("INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
      db.transaction(() => {
        Object.entries(normalized).forEach(([key, value]) => upsert.run(key, String(value)));
        if (args.timezone) upsert.run("timezone", args.timezone);
      })();
      return { saved: { ...normalized, timezone: args.timezone ?? current.timezone } };
    },
  }),

  // ---------- Documents ----------
  defineTool({
    name: "list_documents",
    label: "Looking through your PDFs",
    description: "List uploaded PDFs with IDs, course, AI summary, and topic titles.",
    risk: "read",
    schema: z.object({ courseId: z.string().optional() }),
    run: (args) => {
      const codes = new Map(getCourses().map((course) => [course.id, course.code]));
      return getDocuments().filter((document) => !args.courseId || document.course_id === args.courseId).map((document) => ({
        id: document.id, name: document.file_name, course: codes.get(document.course_id), status: document.status,
        summary: document.analysis_source === "ai" ? (document.summary ?? "").slice(0, 600) : "",
        topics: getDocumentTopics(document.id).map((topic) => `${topic.title} (${topic.difficulty})`),
        characters: document.extracted_text?.length ?? 0, hasNotes: Boolean(getDocumentNotes(document.id)?.notes),
      }));
    },
  }),
  defineTool({
    name: "search_documents",
    label: "Searching your PDFs",
    description: "Keyword search across the text of uploaded PDFs (or one PDF). Returns matching passages with the document name. Use to ground answers in course material.",
    risk: "read",
    schema: z.object({ query: z.string().trim().min(1).max(300), documentId: z.string().optional() }),
    run: (args) => {
      const documents = (db.prepare("SELECT id, file_name, extracted_text FROM documents").all() as Array<{ id: string; file_name: string; extracted_text: string | null }>)
        .filter((document) => !args.documentId || document.id === args.documentId);
      const results = documents.flatMap((document) => searchText(document.extracted_text ?? "", args.query, 6).map((passage) => ({ documentId: document.id, document: document.file_name, passage })));
      return results.length ? results.slice(0, 15) : { results: [], note: "No passages matched. Try different keywords or read_document." };
    },
  }),
  defineTool({
    name: "read_document",
    label: "Reading a PDF",
    description: "Read the extracted text of a PDF in 8,000-character windows (use offset to continue), or its saved study notes.",
    risk: "read",
    schema: z.object({ documentId: id("Document"), part: z.enum(["text", "notes"]).optional(), offset: z.number().int().min(0).optional() }),
    run: (args) => {
      const document = requireRow<{ file_name: string; extracted_text: string | null }>("documents", args.documentId);
      if (args.part === "notes") return { document: document.file_name, notes: getDocumentNotes(args.documentId)?.notes || "(no notes saved)" };
      const text = document.extracted_text ?? "";
      const offset = args.offset ?? 0;
      return { document: document.file_name, offset, totalCharacters: text.length, nextOffset: offset + 8000 < text.length ? offset + 8000 : null, text: text.slice(offset, offset + 8000) || "(no readable text)" };
    },
  }),
  defineTool({
    name: "save_document_notes",
    label: "Saving study notes",
    description: "Save Markdown study notes for a PDF. mode 'append' adds to existing notes; 'replace' overwrites them.",
    risk: "write",
    schema: z.object({ documentId: id("Document"), notes: z.string().min(1).max(50000), mode: z.enum(["append", "replace"]).optional() }),
    run: (args) => {
      requireRow("documents", args.documentId);
      const existing = getDocumentNotes(args.documentId)?.notes ?? "";
      const notes = (args.mode === "replace" || !existing ? args.notes : `${existing}\n\n${args.notes}`).slice(0, 50000);
      db.prepare(`INSERT INTO document_notes (document_id, notes, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(document_id) DO UPDATE SET notes = excluded.notes, updated_at = datetime('now')`).run(args.documentId, notes);
      return { saved: true, characters: notes.length };
    },
  }),
  defineTool({
    name: "find_learning_resources",
    label: "Finding learning resources",
    description: "Build search links (YouTube lessons, Google Scholar, OpenAlex) for a study topic. Links open search results; they are not verified videos.",
    risk: "read",
    schema: z.object({ topic: z.string().trim().min(2).max(160) }),
    run: (args) => {
      const query = encodeURIComponent(args.topic);
      return {
        youtube: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${args.topic} lecture explained`)}`,
        googleScholar: `https://scholar.google.com/scholar?q=${query}`,
        openAlex: `https://openalex.org/works?search=${query}`,
      };
    },
  }),

  // ---------- YGU UNIPA ----------
  defineTool({
    name: "ygu_period_times",
    label: "Checking YGU period times",
    description: "Official YGU class period start/end times. 'ygu' = standard 105-minute classes; 'icla' = iCLA 75-minute classes.",
    risk: "read",
    schema: z.object({ profile: z.enum(["ygu", "icla"]).optional() }),
    run: (args) => {
      const profile = args.profile ?? "ygu";
      return { profile, periods: periodTimes[profile].map(([start, end], index) => ({ period: index + 1, start, end })), source: "https://www.ygu.ac.jp/news/4107/" };
    },
  }),
  defineTool({
    name: "read_attachment",
    label: "Reading your attachment",
    description: "Read text from a file or UNIPA page the student attached in this chat, in 10,000-character windows.",
    risk: "read",
    schema: z.object({ attachmentId: z.string().min(1), offset: z.number().int().min(0).optional() }),
    run: (args, context) => {
      const attachment = context.attachments.find((item) => item.id === args.attachmentId);
      if (!attachment) throw new ToolError(`No attachment with ID ${args.attachmentId}. Available: ${context.attachments.map((item) => `${item.id} (${item.name})`).join(", ") || "none"}.`);
      const offset = args.offset ?? 0;
      return { name: attachment.name, offset, totalCharacters: attachment.text.length, nextOffset: offset + 10000 < attachment.text.length ? offset + 10000 : null, text: attachment.text.slice(offset, offset + 10000) };
    },
  }),
  defineTool({
    name: "parse_unipa_timetable",
    label: "Reading your UNIPA timetable",
    description: "Parse a YGU UNIPA timetable or registered-course list (from an attachment or pasted text) into candidate courses with weekly meetings, converting periods (1限, Period 2, 月3) to real times. Review the result, fix obvious mistakes, then call import_courses.",
    risk: "read",
    schema: z.object({ attachmentId: z.string().optional(), text: z.string().max(60000).optional().describe("Pasted UNIPA rows when there is no attachment"), profile: z.enum(["ygu", "icla"]).optional() }),
    run: (args, context) => {
      const attachment = args.attachmentId ? context.attachments.find((item) => item.id === args.attachmentId) : undefined;
      if (args.attachmentId && !attachment) throw new ToolError(`No attachment with ID ${args.attachmentId}.`);
      let source = attachment?.text ?? args.text ?? "";
      const rowsSection = /### Timetable rows detected \(tab separated\)\n([\s\S]*?)\n\n### Full page text/.exec(source);
      if (rowsSection && rowsSection[1].trim() !== "(none)") source = rowsSection[1];
      if (!source.trim()) throw new ToolError("Provide an attachmentId or pasted text.");
      const courses = parseCourseRows(source, args.profile ?? "ygu").map(({ key, ...course }) => {
        void key;
        return { ...course, meetings: course.meetings.map((meeting) => ({ ...meeting, day: days[meeting.dayOfWeek] })) };
      });
      return courses.length
        ? { profile: args.profile ?? "ygu", candidates: courses.slice(0, 40), note: "Codes starting with UNIPA- were generated because no course code was found. Check times and rooms before importing." }
        : { candidates: [], note: "No course rows were recognized. Read the attachment and extract courses yourself, then call import_courses." };
    },
  }),
  defineTool({
    name: "import_courses",
    label: "Importing your classes",
    description: "Import several courses with weekly meetings at once (for example from UNIPA). Duplicates (same code and name) are skipped automatically.",
    risk: "write",
    schema: z.object({ courses: z.array(importedCourseSchema).min(1).max(40) }),
    run: (args) => insertCourses(args.courses),
  }),
];

export type RegisteredTool = (typeof tools)[number];

export const agentTools = new Map(tools.map((tool) => [tool.name, tool]));

export const agentToolSpecs: AgentToolSpec[] = tools.map((tool) => ({
  name: tool.name,
  description: tool.description,
  parameters: sanitizeSchema(z.toJSONSchema(tool.schema, { io: "input", unrepresentable: "any" })) as Record<string, unknown>,
}));

export type ToolOutcome = { ok: boolean; output: unknown; changed: boolean };

export async function executeTool(name: string, rawArgs: Record<string, unknown>, context: ToolContext): Promise<ToolOutcome> {
  const tool = agentTools.get(name);
  if (!tool) return { ok: false, output: { error: `Unknown tool "${name}".` }, changed: false };
  const parsed = tool.schema.safeParse(rawArgs);
  if (!parsed.success) {
    return { ok: false, output: { error: `Invalid arguments for ${name}: ${parsed.error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; ")}` }, changed: false };
  }
  try {
    const output = await tool.run(parsed.data, context);
    return { ok: true, output, changed: tool.risk !== "read" };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The tool failed.";
    return { ok: false, output: { error: message }, changed: false };
  }
}

export function describeToolCall(name: string, rawArgs: Record<string, unknown>) {
  const tool = agentTools.get(name);
  const parsed = tool?.schema.safeParse(rawArgs);
  if (!tool || !parsed?.success) return `Run ${name}`;
  try {
    return tool.describe?.(parsed.data) ?? tool.label;
  } catch {
    return tool.label;
  }
}
