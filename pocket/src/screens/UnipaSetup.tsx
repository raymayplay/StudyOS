import { useState } from "react";
import { Check, Copy } from "lucide-react";

import { unipaBookmarklet } from "../unipaButton";
import { Button, Sheet } from "../ui";

/** Step-by-step: add the "Send to StudyOS" button to Safari (done once). */
export function UnipaSetup({ onClose }: { onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const code = unipaBookmarklet();

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      window.prompt("Copy this button code:", code);
    }
  };

  return <Sheet title="UNIPA one-tap button" onClose={onClose}>
    <p className="text-sm text-muted">Add a <b>Send to StudyOS</b> button to Safari once. Then on any UNIPA page (timetable, assignments, notices) one tap brings it into StudyOS. Your UNIPA password never leaves UNIPA, and nothing in UNIPA is changed.</p>

    <div className="rounded-2xl bg-surface p-4">
      <p className="font-semibold">Set it up (one time, about 1 minute)</p>
      <ol className="mt-2 list-decimal space-y-2 pl-5 text-[15px]">
        <li><Button className="mt-1" onClick={() => void copy()}>{copied ? <><Check className="h-4 w-4" /> Copied</> : <><Copy className="h-4 w-4" /> Copy the button code</>}</Button></li>
        <li>In <b>Safari</b> (any page, even this one), tap <b>Share</b> → <b>Add Bookmark</b> → <b>Save</b>.</li>
        <li>Tap the <b>Bookmarks</b> icon (📖) → <b>Edit</b> → tap the bookmark you just saved.</li>
        <li>Change the name to <b>Send to StudyOS</b>. Clear the address, <b>paste</b> the code, then tap <b>Done</b>.</li>
      </ol>
    </div>

    <div className="rounded-2xl bg-surface p-4">
      <p className="font-semibold">Use it</p>
      <ol className="mt-2 list-decimal space-y-2 pl-5 text-[15px]">
        <li>Open <b>UNIPA</b> in Safari, log in, and go to your <b>timetable (時間割)</b>, <b>assignments (課題)</b>, or <b>notices</b>.</li>
        <li>Tap the address bar, type <b>Send</b>, and tap <b>Send to StudyOS</b> (or open it from Bookmarks).</li>
        <li>In the panel that appears, tap <b>Copy all of UNIPA</b> to read every section (timetable, assignments, notices, grades, files), or <b>Copy this page</b>.</li>
        <li>Open the StudyOS app → <b>Assistant</b> → <b>Import from UNIPA</b>.</li>
      </ol>
    </div>

    <p className="text-xs text-muted">On a computer, drag this link to your bookmarks bar instead: <a href={code} onClick={(event) => event.preventDefault()} className="font-semibold text-accent">Send to StudyOS</a>. The page you send (which may include your name and student number) goes to the AI only to read your schedule.</p>
  </Sheet>;
}
