"use client";

import { useState, useTransition } from "react";
import { unlinkAccountAction } from "@/app/actions";

export function UnlinkButton({ provider, label }: { provider: string; label: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await unlinkAccountAction(provider);
            setError(result.ok ? null : result.error);
          })
        }
        aria-label={`Disconnect ${label}`}
        className="rounded-full border border-ink/15 px-3 py-1 text-xs font-semibold text-ink/70 transition hover:border-ink/40 hover:text-ink disabled:opacity-50"
      >
        {pending ? "Disconnecting…" : "Disconnect"}
      </button>
      {error && (
        <p role="status" className="max-w-64 text-right text-xs text-ink/80">
          {error}
        </p>
      )}
    </div>
  );
}
