import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";

export default async function LegacyResourcesPage() {
  await requireOwner();
  redirect("/resources");
}
