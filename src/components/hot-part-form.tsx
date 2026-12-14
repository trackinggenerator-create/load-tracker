"use client";

import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { addHotParts, type PartResult } from "@/app/ebay/parts/actions";
import { ui } from "./ui";

function AddButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={`${ui.secondary} flex-none`}>
      {pending ? "Adding…" : "Add"}
    </button>
  );
}

/** Box to add hot part numbers, several at once (commas or one per line), with an optional brand and note. Clears itself after adding. */
export function HotPartForm() {
  const [result, action] = useActionState<PartResult, FormData>(addHotParts, null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (result?.ok) form.current?.reset();
  }, [result]);

  return (
    <form ref={form} action={action} className="flex flex-col gap-2">
      <label htmlFor="hot-parts" className={ui.label}>
        Add part numbers
      </label>
      <div className="flex items-start gap-2">
        {/* A textarea, not an input: an input turns the line breaks of a pasted list into spaces. */}
        <textarea
          id="hot-parts"
          name="parts"
          rows={1}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="e.g. SFP-10G-SR, MCX4121A"
          maxLength={4000}
          onKeyDown={(e) => {
            // Enter adds, like a one-line box; Shift+Enter starts a new line.
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
          className={`${ui.input} max-h-48 resize-none py-3 leading-6 [field-sizing:content]`}
        />
        <AddButton />
      </div>
      <div className="flex gap-2">
        <label htmlFor="hot-brand" className="sr-only">
          Brand (optional)
        </label>
        <input id="hot-brand" name="brand" autoComplete="off" placeholder="Brand" maxLength={60} className={`${ui.input} flex-none basis-[42%]`} />
        <label htmlFor="hot-note" className="sr-only">
          Note (optional)
        </label>
        <input id="hot-note" name="note" autoComplete="off" placeholder="Note" maxLength={200} className={`${ui.input} min-w-0 flex-1`} />
      </div>
      <p className="text-[13px] text-muted">
        Add several at once: separate them with commas, or paste a list with one per line. Brand and note are optional.
        Dashes, spaces and capitals don&apos;t matter: SFP-10G-SR also
        finds &ldquo;sfp 10g sr&rdquo;.
      </p>
      {result && <p className={result.ok ? ui.ok : ui.alert}>{result.message}</p>}
    </form>
  );
}
