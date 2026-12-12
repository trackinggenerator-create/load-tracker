"use client";

import { useFormStatus } from "react-dom";
import { ui } from "./ui";

/** Submit button for the "Check now" form; says "Checking…" while it runs. */
export function CheckNowButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={`${ui.secondary} flex-none`}>
      {pending ? "Checking…" : "Check now"}
    </button>
  );
}
