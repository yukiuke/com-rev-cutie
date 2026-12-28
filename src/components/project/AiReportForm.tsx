"use client";

import { useState, useTransition } from "react";
import { submitAiReportAction, type ActionResult } from "@/app/actions";

const inputCls = "rounded-lg border border-ink/10 bg-canvas px-2 py-1.5 text-sm";

export function AiReportForm({ slug, projectId }: { slug: string; projectId: string }) {
  const [note, setNote] = useState("");
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <details className="tile p-5">
      <summary className="cursor-pointer text-sm font-bold tracking-wide text-ink/70 uppercase">
        Report AI assistance
      </summary>
      <form
        className="mt-4 flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          startTransition(async () => {
            setResult(await submitAiReportAction(slug, { projectId, note }));
          });
        }}
      >
        <p className="text-xs text-ink/60">
          Staff review these reports. A pending report is not shown on the public page. Confirmation adds the
          AI-Assisted tag.
        </p>
        <label className="flex flex-col gap-1 text-xs font-semibold">
          Why do you think this project is AI-assisted?
          <textarea
            required
            minLength={20}
            maxLength={500}
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className={inputCls}
          />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="rounded-xl bg-ink px-4 py-2 text-sm font-semibold text-card disabled:opacity-50"
          >
            {pending ? "Filing…" : "File report"}
          </button>
          {result && (
            <p role="status" className={`text-sm ${result.ok ? "font-semibold" : "text-ink/80"}`}>
              {result.ok ? result.message : result.error}
            </p>
          )}
        </div>
      </form>
    </details>
  );
}
