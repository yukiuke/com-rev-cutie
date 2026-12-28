"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import type { CpuArch, TargetOs } from "@db/schema";
import { submitReviewAction, submitSecurityReportAction, updateReviewAction, type ActionResult } from "@/app/actions";
import type { ReviewInfo } from "@/lib/queries";
import {
  CPU_ARCH,
  OS_LABELS,
  REVIEW_TAGS,
  SECURITY_BEHAVIORS,
  TAG_LABELS,
  TARGET_OS,
} from "@/lib/constants";
import { atLeast } from "@/lib/auth/tiers";
import { TIER_LABEL } from "@/lib/format";
import { HelpLink } from "@/components/HelpLink";
import { useUserContext } from "@/components/providers/UserContextProvider";

interface ReleaseOption {
  id: string;
  versionTag: string;
  isLatest: boolean;
}

const RATING_STEPS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
const DIMENSIONS = [
  ["performanceScore", "Performance"],
  ["originalityScore", "Originality"],
  ["completenessScore", "Completeness"],
  ["setupEaseScore", "Setup ease"],
] as const;
type DimensionKey = (typeof DIMENSIONS)[number][0];

const inputCls = "rounded-lg border border-ink/10 bg-canvas px-2 py-1.5 text-sm";

function Status({ result }: { result: ActionResult | null }) {
  if (!result) return null;
  return (
    <p role="status" className={`text-sm ${result.ok ? "font-semibold" : "text-ink/80"}`}>
      {result.ok ? result.message : result.error}
    </p>
  );
}

export function ReviewForm({
  slug,
  releases,
  editing,
  onCancelEdit,
}: {
  slug: string;
  releases: ReleaseOption[];
  editing?: ReviewInfo;
  onCancelEdit?: () => void;
}) {
  const { session, os: detectedOs, arch: detectedArch } = useUserContext();
  const [releaseId, setReleaseId] = useState(
    editing?.releaseId ?? releases.find((r) => r.isLatest)?.id ?? releases[0]?.id ?? "",
  );
  const [os, setOs] = useState<TargetOs>(editing?.os ?? "windows");
  const [arch, setArch] = useState<CpuArch>((editing?.arch as CpuArch | undefined) ?? "x86_64");
  const [scores, setScores] = useState<Record<DimensionKey, number>>({
    performanceScore: editing?.performanceScore ?? 4,
    originalityScore: editing?.originalityScore ?? 4,
    completenessScore: editing?.completenessScore ?? 4,
    setupEaseScore: editing?.setupEaseScore ?? 4,
  });
  const [tags, setTags] = useState<string[]>(editing?.tags ?? []);
  const [hardwareNotes, setHardwareNotes] = useState(editing?.hardwareNotes ?? "");
  const [body, setBody] = useState(editing?.body ?? "");
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (editing) return;
    if (detectedOs) setOs(detectedOs);
    if (detectedArch && detectedArch !== "other") setArch(detectedArch);
  }, [detectedOs, detectedArch, editing]);

  if (!session) {
    return (
      <div className="tile p-5 text-sm">
        <Link href="/signin" className="font-semibold underline">
          Sign in
        </Link>{" "}
        to leave a version-pinned review.
      </div>
    );
  }
  if (releases.length === 0) return null;

  const toggleTag = (t: string) =>
    setTags((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : cur.length < 3 ? [...cur, t] : cur));

  return (
    <form
      className="tile flex flex-col gap-4 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const payload = {
            os,
            arch,
            ...scores,
            tags,
            hardwareNotes: hardwareNotes || undefined,
            body: body || undefined,
          };
          const res = editing
            ? await updateReviewAction(slug, { reviewId: editing.id, ...payload })
            : await submitReviewAction(slug, { releaseId, ...payload });
          setResult(res);
          if (res.ok && editing) {
            onCancelEdit?.();
          } else if (res.ok) {
            setBody("");
            setTags([]);
          }
        });
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-bold tracking-wide text-ink/70 uppercase">
          {editing ? "Edit your review" : "Write a review"}{" "}
          <HelpLink id="write-review" label="How do I write a review?" />
        </h2>
        <span className="pill bg-ink text-card">Reviewing as {TIER_LABEL[session.tier]}</span>
      </div>

      <p className="text-xs text-ink/60">
        A withdrawn review cannot be replaced on that release.
      </p>

      <div className="grid gap-3 sm:grid-cols-3">
        {editing ? (
          <p className="flex flex-col gap-1 text-xs font-semibold">
            Version
            <span className={`${inputCls} font-mono font-normal`}>{editing.versionTag}</span>
          </p>
        ) : (
          <label className="flex flex-col gap-1 text-xs font-semibold">
            Version
            <select value={releaseId} onChange={(e) => setReleaseId(e.target.value)} className={inputCls}>
              {releases.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.versionTag}
                  {r.isLatest ? " (latest)" : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1 text-xs font-semibold">
          OS
          <select value={os} onChange={(e) => setOs(e.target.value as TargetOs)} className={inputCls}>
            {TARGET_OS.map((o) => (
              <option key={o} value={o}>
                {OS_LABELS[o]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold">
          Architecture
          <select value={arch} onChange={(e) => setArch(e.target.value as CpuArch)} className={inputCls}>
            {CPU_ARCH.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        {DIMENSIONS.map(([key, label]) => (
          <label key={key} className="flex flex-col gap-1 text-xs font-semibold">
            {label}
            <select
              value={scores[key]}
              onChange={(e) => setScores((s) => ({ ...s, [key]: Number(e.target.value) }))}
              className={`${inputCls} font-mono`}
            >
              {RATING_STEPS.map((v) => (
                <option key={v} value={v}>
                  {v.toFixed(1)}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-xs font-semibold">Tags (up to 3)</legend>
        <div className="flex flex-wrap gap-1.5">
          {REVIEW_TAGS.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tags.includes(t)}
              onClick={() => toggleTag(t)}
              className={`pill cursor-pointer border ${
                tags.includes(t) ? "border-cta bg-cta text-ink" : "border-ink/10 bg-card text-ink/70"
              }`}
            >
              {TAG_LABELS[t]}
            </button>
          ))}
        </div>
      </fieldset>

      <label className="flex flex-col gap-1 text-xs font-semibold">
        Hardware notes <span className="font-normal text-ink/50">GPU, driver, Proton version (optional)</span>
        <input
          value={hardwareNotes}
          onChange={(e) => setHardwareNotes(e.target.value)}
          maxLength={160}
          className={inputCls}
          placeholder="Steam Deck OLED, Proton 9"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-semibold">
        Review
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={4000}
          rows={4}
          className={inputCls}
          placeholder="Input latency, netplay stability, setup gotchas…"
        />
      </label>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-xl bg-cta px-4 py-2 text-sm font-semibold text-ink disabled:opacity-50"
        >
          {pending ? (editing ? "Saving…" : "Submitting…") : editing ? "Save changes" : "Submit review"}
        </button>
        {editing && onCancelEdit && (
          <button
            type="button"
            onClick={onCancelEdit}
            className="rounded-xl border border-ink/10 bg-card px-4 py-2 text-sm font-semibold text-ink"
          >
            Cancel
          </button>
        )}
        <Status result={result} />
      </div>
    </form>
  );
}

const EVIDENCE_HINT = "virustotal.com, hybrid-analysis.com, or any.run report URL";

export function SecurityReportForm({ slug, releases }: { slug: string; releases: ReleaseOption[] }) {
  const { session } = useUserContext();
  const [releaseId, setReleaseId] = useState(releases.find((r) => r.isLatest)?.id ?? releases[0]?.id ?? "");
  const [behaviorCategory, setBehavior] = useState<(typeof SECURITY_BEHAVIORS)[number]>("unauthorized_network");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [description, setDescription] = useState("");
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  if (!session || !atLeast(session.tier, "tier_1_community") || releases.length === 0) return null;

  return (
    <details className="tile p-5">
      <summary className="cursor-pointer text-sm font-bold tracking-wide text-ink/70 uppercase">
        Report a security issue
      </summary>
      <form
        className="mt-4 flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          startTransition(async () => {
            setResult(await submitSecurityReportAction(slug, { releaseId, behaviorCategory, evidenceUrl, description }));
          });
        }}
      >
        <p className="text-xs text-ink/60">
          Reports need sandbox evidence and are verified before they affect the trust index.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs font-semibold">
            Version
            <select value={releaseId} onChange={(e) => setReleaseId(e.target.value)} className={inputCls}>
              {releases.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.versionTag}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold">
            Behavior
            <select
              value={behaviorCategory}
              onChange={(e) => setBehavior(e.target.value as (typeof SECURITY_BEHAVIORS)[number])}
              className={inputCls}
            >
              {SECURITY_BEHAVIORS.map((b) => (
                <option key={b} value={b}>
                  {b.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="flex flex-col gap-1 text-xs font-semibold">
          Evidence URL
          <input
            type="url"
            required
            value={evidenceUrl}
            onChange={(e) => setEvidenceUrl(e.target.value)}
            placeholder={EVIDENCE_HINT}
            className={inputCls}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold">
          What did you observe?
          <textarea
            required
            minLength={20}
            maxLength={4000}
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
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
          <Status result={result} />
        </div>
      </form>
    </details>
  );
}
