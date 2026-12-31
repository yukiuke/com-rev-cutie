"use client";

import { useState, useTransition } from "react";
import { claimProjectAction } from "@/app/actions";

export function ClaimProject({
  slug,
  projectId,
  canClaim,
}: {
  slug: string;
  projectId: string;
  canClaim: boolean;
}) {
  const [result, setResult] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!canClaim) {
    return (
      <p className="text-sm text-card/70">
        Link the GitHub or GitLab account that owns this repository to claim it. Organization and Codeberg repos cannot
        be claimed yet.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        disabled={pending}
        className="w-fit rounded-lg bg-cta px-3 py-1.5 text-sm font-semibold text-ink disabled:opacity-50"
        onClick={() => {
          startTransition(async () => {
            const res = await claimProjectAction(slug, projectId);
            setResult(res.ok ? res.message : res.error);
          });
        }}
      >
        {pending ? "Claiming…" : "Claim"}
      </button>
      {result && (
        <p className="text-sm text-card/80" role="status">
          {result}
        </p>
      )}
    </div>
  );
}
