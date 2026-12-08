import { AppShell } from "@/components/app-shell";
import { DeadlineReminders } from "@/components/deadline-reminders";
import { requireOwner } from "@/lib/auth";
import { getAssignments, getExams } from "@/lib/db";

export default async function WorkspaceLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await requireOwner();
  const deadlines = [
    ...getExams().map((exam) => ({ id: `exam-${exam.id}`, title: exam.title, dueDate: exam.date, type: "Exam", completed: false })),
    ...getAssignments().map((assignment) => ({ id: `assignment-${assignment.id}`, title: assignment.title, dueDate: assignment.due_date, type: "Assignment", completed: Boolean(assignment.is_completed) })),
  ].filter((deadline) => !deadline.completed);

  return <AppShell user={user}>
    {children}
    <DeadlineReminders deadlines={deadlines} />
  </AppShell>;
}
