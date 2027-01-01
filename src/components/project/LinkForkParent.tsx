"use client";

import { useState, useTransition } from "react";
import { linkForkParentAction } from "@/app/actions";
import { atLeast } from "@/lib/auth/tiers";
import { useUserContext } from "@/components/providers/UserContextProvider";

export function LinkForkParent({
  slug,
  projectId,
  hasParent,
  isMaintainer,
  options,
}: {
  slug: string;
  projectId: string;
  hasParent: boolean;
  isMaintainer: boolean;
  options: { id: string; name: string }[];
}) {
  const { session } = useUserContext();
  const [parentId, setParentId] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!session || !atLeast(session.tier, "tier_2_developer")) return null;
  if (hasParent && !isMaintainer) return null;

  return (
    <form
      className="mt-3 flex flex-wrap items-center gap-2 border-t border-ink/10 pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!parentId) return;
        startTransition(async () => {
          const res = await linkForkParentAction(slug, { projectId, parentProjectId: parentId });
          setResult(res.ok ? res.message : res.error);
        });
      }}
    >
      <label htmlFor="fork-parent" className="text-xs font-semibold">
        Link Fork Parent
      </label>
      <select
        id="fork-parent"
        value={parentId}
        onChange={(e) => setParentId(e.target.value)}
        className="min-w-0 flex-1 rounded-lg border border-ink/10 bg-canvas px-2 py-1 text-sm"
      >
        <option value="">Choose upstream project…</option>
        {options
          .filter((o) => o.id !== projectId)
          .map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
      </select>
      <button
        type="submit"
        disabled={pending || !parentId}
        className="rounded-lg bg-cta px-3 py-1 text-xs font-semibold text-ink disabled:opacity-50"
      >
        {pending ? "Linking…" : "Link"}
      </button>
      {result && <p className="w-full text-xs text-ink/70" role="status">{result}</p>}
    </form>
  );
}
