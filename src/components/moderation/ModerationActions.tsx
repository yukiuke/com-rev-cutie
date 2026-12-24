"use client";

import { useState, useTransition } from "react";
import type { SecurityFlagStatus } from "@db/schema";
import { moderateSecurityReportAction, type ActionResult } from "@/app/actions";
import type { MODERATION_OUTCOMES } from "@/lib/validation/schemas";

type Outcome = (typeof MODERATION_OUTCOMES)[number];

const ACTIONS: Partial<Record<SecurityFlagStatus, { outcome: Outcome; label: string; primary?: boolean }[]>> = {
  pending_verification: [
    { outcome: "verified_threat", label: "Verify threat", primary: true },
    { outcome: "false_positive", label: "Dismiss" },
  ],
  verified_threat: [
    { outcome: "resolved_in_newer_release", label: "Mark resolved", primary: true },
    { outcome: "false_positive", label: "Mark false positive" },
  ],
};

export function ModerationActions({
  reportId,
  slug,
  status,
}: {
  reportId: string;
  slug: string;
  status: SecurityFlagStatus;
}) {
  const [note, setNote] = useState("");
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const actions = ACTIONS[status] ?? [];

  if (result?.ok) {
    return (
      <p role="status" className="text-sm font-semibold">
        {result.message}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-xs font-semibold">
        Note (optional)
        <textarea
          rows={2}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="rounded-lg border border-ink/10 bg-canvas px-2 py-1.5 text-sm font-normal"
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        {actions.map((a) => (
          <button
            key={a.outcome}
            type="button"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                setResult(
                  await moderateSecurityReportAction(slug, {
                    reportId,
                    status: a.outcome,
                    ...(note.trim() ? { note } : {}),
                  }),
                );
              })
            }
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition focus-visible:ring-2 focus-visible:ring-cta focus-visible:outline-none disabled:opacity-50 ${
              a.primary ? "bg-ink text-card" : "border border-ink/20 text-ink hover:border-cta"
            }`}
          >
            {a.label}
          </button>
        ))}
        {result && !result.ok && (
          <p role="status" className="text-sm text-ink/80">
            {result.error}
          </p>
        )}
      </div>
    </div>
  );
}
