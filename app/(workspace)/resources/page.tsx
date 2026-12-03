import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";

export default async function ResourcesPage() {
  await requireOwner();
  redirect("/planner#resources");
}
