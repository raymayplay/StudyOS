// Classes for professors and students: roster with photos, swipe attendance, and notes/files.
// Same storage rules as chat and rooms: one small record per fact, so concurrent writes never collide.
//   class/<id>/meta                        { id, name, code, teacherId, teacherName, createdAt }  (written once)
//   classcode/<CODE>                       class id (onlyIfNew)
//   teaching/<teacherId>/<classId>         classes a professor teaches
//   enrolled/<userId>/<classId>            classes a student joined
//   class/<id>/student/<studentKey>        { key, userId?, name, studentNo, photo?, source, joinedAt }
//   photo/<userId>                         a student's own profile photo (small JPEG data URL)
//   class/<id>/session/<sessionId>         { id, title, date, createdAt }
//   class/<id>/mark/<sessionId>/<student>  { status, at }   (one record per student per session)
//   class/<id>/note/<stamp>                { title, body, file?, author, createdAt }
//   class/<id>/file/<stamp>                { name, type, data }  (base64, up to ~3 MB)
import { randomBytes, randomUUID } from "node:crypto";

import { ApiError, sortableStamp, type KV, type PublicUser } from "./social.ts";

type ClassMeta = { id: string; name: string; code: string; teacherId: string; teacherName: string; createdAt: string };
export type Student = { key: string; userId?: string; name: string; studentNo: string; photo?: string; source: "app" | "manual"; joinedAt: string };
type Session = { id: string; title: string; date: string; createdAt: string };
export type Status = "present" | "absent" | "late";
type Note = { title: string; body: string; file?: { name: string; type: string; size: number }; author: string; createdAt: string };

const MAX_PHOTO_CHARS = 200_000; // ~150 KB image; the app shrinks photos before upload
const MAX_FILE_BYTES = 3 * 1024 * 1024;
const tail = (key: string) => key.split("/").at(-1)!;
const isPhoto = (value: unknown): value is string => typeof value === "string" && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value) && value.length <= MAX_PHOTO_CHARS;

export class Classes {
  private readonly kv: KV;

  constructor(kv: KV) {
    this.kv = kv;
  }

  private meta(classId: string) {
    return this.kv.get(`class/${classId}/meta`, { type: "json" }) as Promise<ClassMeta | null>;
  }

  /** Teacher of the class, or a student in it. */
  private async access(me: PublicUser, classId: string) {
    const meta = await this.meta(classId);
    if (!meta) throw new ApiError("This class no longer exists.", 404);
    if (meta.teacherId === me.id) return { meta, teacher: true };
    if (await this.kv.get(`class/${classId}/student/${me.id}`, { type: "json" })) return { meta, teacher: false };
    throw new ApiError("Join this class first.", 403);
  }

  private async requireTeacher(me: PublicUser, classId: string) {
    const result = await this.access(me, classId);
    if (!result.teacher) throw new ApiError("Only the professor can do that.", 403);
    return result.meta;
  }

  // ----- Photos -----

  async setMyPhoto(me: PublicUser, photo: string | null) {
    if (photo === null) {
      await this.kv.delete(`photo/${me.id}`);
      return { ok: true };
    }
    if (!isPhoto(photo)) throw new ApiError("Use a JPEG or PNG photo (the app shrinks it automatically).");
    await this.kv.setJSON(`photo/${me.id}`, photo);
    return { ok: true };
  }

  async myPhoto(me: PublicUser) {
    return { photo: (await this.kv.get(`photo/${me.id}`, { type: "json" }) as string | null) ?? null };
  }

  // ----- Classes -----

  async create(me: PublicUser, name: string) {
    const className = name.trim().slice(0, 80);
    if (!className) throw new ApiError("Give the class a name.");
    const id = randomUUID();
    let code = "";
    for (let attempt = 0; attempt < 8 && !code; attempt += 1) {
      const candidate = Array.from(randomBytes(6), (byte) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[byte % 32]).join("");
      if ((await this.kv.setJSON(`classcode/${candidate}`, id, { onlyIfNew: true })).modified) code = candidate;
    }
    if (!code) throw new ApiError("Couldn't create a class code. Try again.", 500);
    await this.kv.setJSON(`class/${id}/meta`, { id, name: className, code, teacherId: me.id, teacherName: me.displayName, createdAt: new Date().toISOString() } satisfies ClassMeta);
    await this.kv.setJSON(`teaching/${me.id}/${id}`, 1);
    return { id, name: className, code };
  }

  async join(me: PublicUser, code: string, studentNo = "") {
    const classId = await this.kv.get(`classcode/${code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "")}`, { type: "json" }) as string | null;
    const meta = classId ? await this.meta(classId) : null;
    if (!meta) throw new ApiError("No class has that code. Check it with your professor.", 404);
    if (meta.teacherId === me.id) throw new ApiError("You teach this class.");
    await this.kv.setJSON(`class/${meta.id}/student/${me.id}`, { key: me.id, userId: me.id, name: me.displayName, studentNo: studentNo.trim().slice(0, 30), source: "app", joinedAt: new Date().toISOString() } satisfies Student);
    await this.kv.setJSON(`enrolled/${me.id}/${meta.id}`, 1);
    return { id: meta.id, name: meta.name, teacherName: meta.teacherName };
  }

  async leave(me: PublicUser, classId: string) {
    await Promise.all([this.kv.delete(`class/${classId}/student/${me.id}`), this.kv.delete(`enrolled/${me.id}/${classId}`)]);
    return { ok: true };
  }

  async list(me: PublicUser) {
    const load = async (prefix: string) => (await Promise.all((await this.kv.list({ prefix })).blobs.map(({ key }) => this.meta(tail(key))))).filter((meta) => meta !== null);
    const [teaching, enrolled] = await Promise.all([load(`teaching/${me.id}/`), load(`enrolled/${me.id}/`)]);
    return {
      teaching: teaching.map(({ id, name, code }) => ({ id, name, code })),
      enrolled: enrolled.map(({ id, name, teacherName }) => ({ id, name, teacherName })),
    };
  }

  // ----- Roster -----

  async roster(me: PublicUser, classId: string): Promise<Student[]> {
    await this.requireTeacher(me, classId);
    const prefix = `class/${classId}/student/`;
    const students = await Promise.all((await this.kv.list({ prefix })).blobs.map(async ({ key }) => {
      const student = await this.kv.get(key, { type: "json" }) as Student | null;
      if (!student) return null;
      // App students' own profile photo is used unless the professor set one.
      const photo = student.photo ?? (student.userId ? (await this.kv.get(`photo/${student.userId}`, { type: "json" }) as string | null) ?? undefined : undefined);
      return { ...student, photo };
    }));
    return students.filter((student) => student !== null).sort((a, b) => a.name.localeCompare(b.name));
  }

  async addStudent(me: PublicUser, classId: string, input: { name: string; studentNo?: string; photo?: string }) {
    await this.requireTeacher(me, classId);
    const name = input.name.trim().slice(0, 80);
    if (!name) throw new ApiError("Enter the student's name.");
    if (input.photo && !isPhoto(input.photo)) throw new ApiError("Use a JPEG or PNG photo.");
    const student: Student = { key: `m-${randomUUID()}`, name, studentNo: (input.studentNo ?? "").trim().slice(0, 30), ...(input.photo ? { photo: input.photo } : {}), source: "manual", joinedAt: new Date().toISOString() };
    await this.kv.setJSON(`class/${classId}/student/${student.key}`, student);
    return student;
  }

  async updateStudent(me: PublicUser, classId: string, studentKey: string, input: { name?: string; studentNo?: string; photo?: string | null }) {
    await this.requireTeacher(me, classId);
    const student = await this.kv.get(`class/${classId}/student/${studentKey}`, { type: "json" }) as Student | null;
    if (!student) throw new ApiError("That student isn't in this class.", 404);
    if (input.photo && !isPhoto(input.photo)) throw new ApiError("Use a JPEG or PNG photo.");
    const next: Student = { ...student, ...(input.name?.trim() ? { name: input.name.trim().slice(0, 80) } : {}), ...(input.studentNo !== undefined ? { studentNo: input.studentNo.trim().slice(0, 30) } : {}) };
    if (input.photo === null) delete next.photo;
    else if (input.photo) next.photo = input.photo;
    await this.kv.setJSON(`class/${classId}/student/${studentKey}`, next);
    return next;
  }

  async removeStudent(me: PublicUser, classId: string, studentKey: string) {
    await this.requireTeacher(me, classId);
    await this.kv.delete(`class/${classId}/student/${studentKey}`);
    if (!studentKey.startsWith("m-")) await this.kv.delete(`enrolled/${studentKey}/${classId}`);
    return { ok: true };
  }

  // ----- Attendance -----

  async startSession(me: PublicUser, classId: string, title = "", date = "") {
    await this.requireTeacher(me, classId);
    const day = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : new Date().toISOString().slice(0, 10);
    const session: Session = { id: `${day}-${randomBytes(3).toString("hex")}`, title: title.trim().slice(0, 80) || `Class on ${day}`, date: day, createdAt: new Date().toISOString() };
    await this.kv.setJSON(`class/${classId}/session/${session.id}`, session);
    return session;
  }

  private async sessions(classId: string) {
    const prefix = `class/${classId}/session/`;
    const sessions = await Promise.all((await this.kv.list({ prefix })).blobs.map(({ key }) => this.kv.get(key, { type: "json" }) as Promise<Session | null>));
    return sessions.filter((session) => session !== null).sort((a, b) => b.id.localeCompare(a.id));
  }

  private async marks(classId: string, sessionId: string) {
    const prefix = `class/${classId}/mark/${sessionId}/`;
    const entries = await Promise.all((await this.kv.list({ prefix })).blobs.map(async ({ key }) => [key.slice(prefix.length), await this.kv.get(key, { type: "json" }) as { status: Status } | null] as const));
    return Object.fromEntries(entries.filter(([, value]) => value).map(([student, value]) => [student, value!.status])) as Record<string, Status>;
  }

  async mark(me: PublicUser, classId: string, sessionId: string, marks: Array<{ student: string; status: string }>) {
    await this.requireTeacher(me, classId);
    if (!await this.kv.get(`class/${classId}/session/${sessionId}`, { type: "json" })) throw new ApiError("That attendance session doesn't exist.", 404);
    const valid = marks.filter((mark) => ["present", "absent", "late"].includes(mark.status) && typeof mark.student === "string" && mark.student).slice(0, 500);
    await Promise.all(valid.map((mark) => this.kv.setJSON(`class/${classId}/mark/${sessionId}/${mark.student}`, { status: mark.status, at: new Date().toISOString() })));
    return { saved: valid.length };
  }

  async unmark(me: PublicUser, classId: string, sessionId: string, student: string) {
    await this.requireTeacher(me, classId);
    await this.kv.delete(`class/${classId}/mark/${sessionId}/${student}`);
    return { ok: true };
  }

  /** Professor: every session with counts, plus per-student totals. Student: only their own record. */
  async attendance(me: PublicUser, classId: string) {
    const { teacher } = await this.access(me, classId);
    const sessions = await this.sessions(classId);
    const allMarks = await Promise.all(sessions.map((session) => this.marks(classId, session.id)));
    if (!teacher) {
      return { mine: sessions.map((session, index) => ({ date: session.date, title: session.title, status: allMarks[index][me.id] ?? "not marked" })) };
    }
    const roster = await this.roster(me, classId);
    const students = roster.map((student) => {
      const record = allMarks.map((marks) => marks[student.key]);
      return { key: student.key, name: student.name, studentNo: student.studentNo, present: record.filter((s) => s === "present").length, late: record.filter((s) => s === "late").length, absent: record.filter((s) => s === "absent").length };
    });
    return {
      sessions: sessions.map((session, index) => ({ ...session, marks: allMarks[index], counts: { present: Object.values(allMarks[index]).filter((s) => s === "present").length, late: Object.values(allMarks[index]).filter((s) => s === "late").length, absent: Object.values(allMarks[index]).filter((s) => s === "absent").length } })),
      students,
    };
  }

  // ----- Notes & files -----

  async postNote(me: PublicUser, classId: string, input: { title: string; body?: string; file?: { name: string; type: string; data: string } }) {
    const meta = await this.requireTeacher(me, classId);
    const title = input.title.trim().slice(0, 120);
    if (!title) throw new ApiError("Give the note a title.");
    const stamp = sortableStamp();
    let file: Note["file"];
    if (input.file) {
      const size = Math.floor((input.file.data.length * 3) / 4);
      if (!/^[A-Za-z0-9+/=]+$/.test(input.file.data)) throw new ApiError("That file couldn't be read.");
      if (size > MAX_FILE_BYTES) throw new ApiError("Files can be up to 3 MB. Split it, or share a link in the note.");
      file = { name: input.file.name.slice(0, 120) || "file", type: input.file.type.slice(0, 100) || "application/octet-stream", size };
      await this.kv.setJSON(`class/${classId}/file/${stamp}`, { ...file, data: input.file.data });
    }
    const note: Note = { title, body: (input.body ?? "").slice(0, 20_000), ...(file ? { file } : {}), author: meta.teacherName, createdAt: new Date().toISOString() };
    await this.kv.setJSON(`class/${classId}/note/${stamp}`, note);
    return { id: stamp, ...note };
  }

  async notes(me: PublicUser, classId: string) {
    const { meta, teacher } = await this.access(me, classId);
    const prefix = `class/${classId}/note/`;
    const notes = await Promise.all((await this.kv.list({ prefix })).blobs.map(async ({ key }) => ({ id: tail(key), ...(await this.kv.get(key, { type: "json" }) as Note) })));
    return { class: { id: meta.id, name: meta.name, code: teacher ? meta.code : undefined, teacherName: meta.teacherName, isTeacher: teacher }, notes: notes.filter((note) => note.title).sort((a, b) => b.id.localeCompare(a.id)) };
  }

  async file(me: PublicUser, classId: string, noteId: string) {
    await this.access(me, classId);
    const file = await this.kv.get(`class/${classId}/file/${noteId}`, { type: "json" }) as { name: string; type: string; data: string } | null;
    if (!file) throw new ApiError("File not found.", 404);
    return file;
  }

  async deleteNote(me: PublicUser, classId: string, noteId: string) {
    await this.requireTeacher(me, classId);
    await Promise.all([this.kv.delete(`class/${classId}/note/${noteId}`), this.kv.delete(`class/${classId}/file/${noteId}`)]);
    return { ok: true };
  }
}
