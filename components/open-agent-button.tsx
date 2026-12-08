"use client";

import type { ReactNode } from "react";

import { OPEN_AGENT_EVENT } from "@/components/study-agent";

/** Opens the global StudyOS agent panel, optionally pre-filling a message the student can edit before sending. */
export function OpenAgentButton({ prompt, className, children }: { prompt?: string; className?: string; children: ReactNode }) {
  return <button type="button" className={className} onClick={() => window.dispatchEvent(new CustomEvent(OPEN_AGENT_EVENT, { detail: { prompt } }))}>{children}</button>;
}
