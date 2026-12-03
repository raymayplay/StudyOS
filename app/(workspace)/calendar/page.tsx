import CalendarView from "@/components/calendar-view";
import { getAssignments, getCourses, getExams } from "@/lib/db";
import { requireOwner } from "@/lib/auth";

export default async function CalendarPage() {
  await requireOwner();
  const courses = getCourses();
  const exams = getExams();
  const assignments = getAssignments();

  return <CalendarView courses={courses} exams={exams} assignments={assignments} />;
}
