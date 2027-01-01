"use client";

import { useState } from "react";
import { updateSettingsAction } from "@/app/admin/actions";
import { TIER_LABEL } from "@/lib/format";
import { VERIFICATION_TIERS, type SiteSettings } from "@/lib/validation/schemas";
import { Btn, ResultLine, useActionRunner } from "./primitives";

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-3 py-3">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 size-4 accent-ink" />
      <span>
        <span className="block font-semibold">{label}</span>
        <span className="block text-sm text-ink/70">{hint}</span>
      </span>
    </label>
  );
}

export function SettingsForm({ initial }: { initial: SiteSettings }) {
  const [s, setS] = useState(initial);
  const { result, run, pending } = useActionRunner();
  const dirty = JSON.stringify(s) !== JSON.stringify(initial);
  const set = <K extends keyof SiteSettings>(k: K, v: SiteSettings[K]) => setS((prev) => ({ ...prev, [k]: v }));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => updateSettingsAction(s));
      }}
      className="tile flex max-w-3xl flex-col divide-y divide-ink/5 px-5 py-2"
    >
      <Toggle
        label="Read-only mode"
        hint="Blocks every write from non-staff accounts (reviews, reports, projects, releases). Browsing keeps working."
        checked={s.readOnlyMode}
        onChange={(v) => set("readOnlyMode", v)}
      />
      <Toggle
        label="Registrations open"
        hint="When off, new accounts can't be created. Existing users can still sign in and link providers."
        checked={s.registrationsOpen}
        onChange={(v) => set("registrationsOpen", v)}
      />
      <label className="flex flex-col gap-1 py-3">
        <span className="font-semibold">Minimum tier to post reviews</span>
        <span className="text-sm text-ink/70">Raise this to shut out throwaway accounts during a brigading wave.</span>
        <select
          value={s.minReviewTier}
          onChange={(e) => set("minReviewTier", e.target.value as SiteSettings["minReviewTier"])}
          className="mt-1 max-w-xs rounded-lg border border-ink/15 bg-canvas px-2 py-1.5 text-sm"
        >
          {VERIFICATION_TIERS.map((t) => (
            <option key={t} value={t}>
              {TIER_LABEL[t]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 py-3">
        <span className="font-semibold">Announcement banner</span>
        <span className="text-sm text-ink/70">Plain text shown under the header on every page. Leave empty to hide it.</span>
        <textarea
          rows={2}
          maxLength={280}
          value={s.announcementBanner}
          onChange={(e) => set("announcementBanner", e.target.value)}
          className="mt-1 rounded-lg border border-ink/15 bg-canvas px-2 py-1.5 text-sm"
        />
        <span className="text-right text-xs text-ink/50">{s.announcementBanner.length}/280</span>
      </label>
      <div className="flex items-center gap-3 py-3">
        <Btn type="submit" variant="primary" disabled={!dirty || pending}>
          {pending ? "Saving..." : "Save settings"}
        </Btn>
        {dirty && (
          <Btn variant="ghost" onClick={() => setS(initial)}>
            Discard changes
          </Btn>
        )}
        <ResultLine result={result} />
      </div>
    </form>
  );
}
