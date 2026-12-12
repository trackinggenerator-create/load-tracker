"use client";

import { useActionState, useRef, useEffect } from "react";
import { useFormStatus } from "react-dom";
import { addIgnoreWords, type IgnoreResult } from "@/app/ebay/ignore/actions";
import { ui } from "./ui";

function AddButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={`${ui.secondary} flex-none`}>
      {pending ? "Adding…" : "Add"}
    </button>
  );
}

/** Box to add ignore words; several at once with commas. Clears itself after a successful add. */
export function IgnoreWordForm() {
  const [result, action] = useActionState<IgnoreResult, FormData>(addIgnoreWords, null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (result?.ok) form.current?.reset();
  }, [result]);

  return (
    <form ref={form} action={action} className="flex flex-col gap-2">
      <label htmlFor="ignore-words" className={ui.label}>
        Add words or phrases
      </label>
      <div className="flex gap-2">
        <input
          id="ignore-words"
          name="words"
          autoComplete="off"
          placeholder="e.g. printer, cisco phone"
          maxLength={4000}
          className={ui.input}
        />
        <AddButton />
      </div>
      <p className="text-[13px] text-muted">Separate several with commas. Matches whole words in the title, any capitals.</p>
      {result && <p className={result.ok ? ui.ok : ui.alert}>{result.message}</p>}
    </form>
  );
}
