import "server-only";

import { randomUUID } from "node:crypto";
import { z } from "zod";

import { db } from "@/lib/db";

export const meetingSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6).describe("0 Sunday, 1 Monday ... 6 Saturday"),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).describe("24-hour HH:MM"),
  endTime: z.string().regex(/^\d{2}:\d{2}$/).describe("24-hour HH:MM"),
  location: z.string().trim().max(160).default(""),
  instructor: z.string().trim().max(160).default(""),
}).refine((meeting) => meeting.endTime > meeting.startTime, { message: "End time must be after start time." });

export const importedCourseSchema = z.object({
  name: z.string().trim().min(1).max(160),
  code: z.string().trim().min(1).max(80),
  description: z.string().trim().max(800).default(""),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#8b5cf6").describe("Hex color such as #8b5cf6"),
  meetings: z.array(meetingSchema).max(8).default([]),
});

export const importedCoursesSchema = z.array(importedCourseSchema).min(1).max(40);

/** Insert courses and their weekly meetings, skipping courses whose code and name already exist. */
export function insertCourses(courses: z.infer<typeof importedCoursesSchema>) {
  const existing = new Set(
    (db.prepare("SELECT code, name FROM courses").all() as Array<{ code: string; name: string }>)
      .map((course) => `${course.code.trim().toLowerCase()}\u0000${course.name.trim().toLowerCase()}`),
  );
  const insert = db.prepare(
    `INSERT INTO courses (id, name, code, description, color, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
  );
  const insertMeeting = db.prepare(
    `INSERT INTO course_meetings (id, course_id, day_of_week, start_time, end_time, location, instructor, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
  );
  const imported: Array<{ id: string; code: string; name: string; meetings: number }> = [];
  const skipped: Array<{ code: string; name: string }> = [];
  db.transaction(() => {
    for (const course of courses) {
      const key = `${course.code.toLowerCase()}\u0000${course.name.toLowerCase()}`;
      if (existing.has(key)) {
        skipped.push({ code: course.code, name: course.name });
        continue;
      }
      const courseId = randomUUID();
      insert.run(courseId, course.name, course.code, course.description, course.color);
      for (const meeting of course.meetings) {
        insertMeeting.run(randomUUID(), courseId, meeting.dayOfWeek, meeting.startTime, meeting.endTime, meeting.location, meeting.instructor);
      }
      existing.add(key);
      imported.push({ id: courseId, code: course.code, name: course.name, meetings: course.meetings.length });
    }
  })();
  return { imported, skipped };
}
