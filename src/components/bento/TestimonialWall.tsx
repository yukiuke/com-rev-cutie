"use client";

import { useMemo, useState, useTransition } from "react";
import type { TargetOs } from "@db/schema";
import { setReviewHelpfulAction, withdrawReviewAction } from "@/app/actions";
import type { ReleaseInfo, ReviewInfo } from "@/lib/queries";
import { ReviewForm } from "@/components/project/ReviewForms";
import { OS_LABELS } from "@/lib/constants";
import { osShort, relativeTime, tagLabel, TIER_LABEL } from "@/lib/format";
import { useUserContext } from "@/components/providers/UserContextProvider";
import { CheckIcon, InfoIcon } from "@/components/icons";

function avg(r: ReviewInfo) {
  return (r.performanceScore + r.originalityScore + r.completenessScore + r.setupEaseScore) / 4;
}

function HardwarePopover({ review, dark = false }: { review: ReviewInfo; dark?: boolean }) {
  return (
    <span className="group/info relative inline-flex">
      <button
        type="button"
        aria-label="Hardware details"
        className={`grid size-5 place-items-center rounded-full ${dark ? "bg-card/10 text-card" : "bg-ink/5 text-ink/60"} hover:text-ink`}
      >
        <InfoIcon size={12} />
      </button>
      <span
        role="tooltip"
        className="invisible absolute right-0 bottom-full z-20 mb-2 w-56 rounded-xl bg-ink p-3 text-[11px] leading-relaxed text-card opacity-0 shadow-lg transition group-focus-within/info:visible group-focus-within/info:opacity-100 group-hover/info:visible group-hover/info:opacity-100"
      >
        <span className="block font-semibold text-safe">
          {OS_LABELS[review.os]} · {review.arch}
        </span>
        <span className="block">{review.hardwareNotes || "No hardware notes provided."}</span>
        <span className="mt-1 block text-card/60">
          Perf {review.performanceScore} · Orig {review.originalityScore} · Comp {review.completenessScore} · Setup{" "}
          {review.setupEaseScore}
        </span>
      </span>
    </span>
  );
}

function ContextPills({ review, dark = false }: { review: ReviewInfo; dark?: boolean }) {
  const base = dark ? "bg-card/10 text-card" : "bg-ink/5 text-ink/80";
  return (
    <div className="flex flex-wrap items-center gap-1">
      <span className={`pill ${base}`}>
        {osShort(review.os)} · {review.arch}
      </span>
      <span className={`pill font-mono ${base}`}>{review.versionTag}</span>
      {review.tags.slice(0, 3).map((t) => (
        <span key={t} className={`pill ${dark ? "bg-safe text-ink" : "bg-cta/30 text-ink"}`}>
          {tagLabel(t)}
        </span>
      ))}
    </div>
  );
}

function helpfulLabel(count: number) {
  return count > 0 ? `Helpful · ${count}` : "Helpful";
}

function HelpfulControl({
  review,
  slug,
  dark = false,
}: {
  review: ReviewInfo;
  slug: string;
  dark?: boolean;
}) {
  const { session } = useUserContext();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const label = helpfulLabel(review.helpfulUpvotes);
  const muted = dark ? "text-card/50" : "text-ink/50";

  if (!session || review.isOwn) {
    return <span className={`text-[11px] ${muted}`}>{label}</span>;
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={pending}
        aria-pressed={review.votedByViewer}
        className={`pill cursor-pointer border text-[11px] transition disabled:opacity-50 ${
          review.votedByViewer
            ? dark
              ? "border-safe bg-safe text-ink"
              : "border-ink bg-ink text-card"
            : dark
              ? "border-card/20 bg-card/10 text-card hover:border-cta"
              : "border-ink/10 bg-card text-ink/70 hover:border-cta"
        }`}
        onClick={() => {
          startTransition(async () => {
            const res = await setReviewHelpfulAction(slug, {
              reviewId: review.id,
              helpful: !review.votedByViewer,
            });
            setError(res.ok ? null : res.error);
          });
        }}
      >
        {pending ? "Saving…" : label}
      </button>
      {error && (
        <span className={`text-[11px] ${muted}`} role="status">
          {error}
        </span>
      )}
    </span>
  );
}

function AuthorControls({
  review,
  slug,
  dark = false,
  onEdit,
}: {
  review: ReviewInfo;
  slug: string;
  dark?: boolean;
  onEdit: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const muted = dark ? "text-card/50" : "text-ink/50";
  const btn = dark
    ? "pill cursor-pointer border border-card/20 bg-card/10 text-card hover:border-cta"
    : "pill cursor-pointer border border-ink/10 bg-card text-ink/70 hover:border-cta";

  if (!review.isOwn) return null;

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <span className="flex flex-wrap items-center gap-1.5">
        <button type="button" className={btn} onClick={onEdit}>
          Edit
        </button>
        {confirming ? (
          <>
            <button
              type="button"
              disabled={pending}
              className={btn}
              onClick={() => {
                startTransition(async () => {
                  const res = await withdrawReviewAction(slug, { reviewId: review.id });
                  setError(res.ok ? null : res.error);
                  if (res.ok) setConfirming(false);
                });
              }}
            >
              {pending ? "Withdrawing…" : "Confirm withdraw"}
            </button>
            <button type="button" className={btn} onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </>
        ) : (
          <button type="button" className={btn} onClick={() => setConfirming(true)}>
            Withdraw
          </button>
        )}
      </span>
      {confirming && (
        <span className={`text-[11px] ${muted}`}>
          A withdrawn review cannot be replaced on that release.
        </span>
      )}
      {error && (
        <span className={`text-[11px] ${muted}`} role="status">
          {error}
        </span>
      )}
    </span>
  );
}

function MaintainerTile({
  review,
  latest,
  slug,
  onEdit,
}: {
  review: ReviewInfo;
  latest: ReleaseInfo | undefined;
  slug: string;
  onEdit: () => void;
}) {
  return (
    <article className="tile-dark flex flex-col gap-3 p-5 sm:col-span-2">
      <header className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-semibold">
          <span className="grid size-6 place-items-center rounded-full bg-safe text-ink">
            <CheckIcon size={13} />
          </span>
          Maintainer note · @{review.username}
        </span>
        <span className="text-[11px] text-card/50">{relativeTime(review.createdAt)}</span>
      </header>
      {review.body && <p className="text-sm whitespace-pre-line text-safe">{review.body}</p>}
      {latest?.sha256Hash && (
        <div className="rounded-xl bg-card/5 p-3">
          <span className="block text-[11px] font-semibold tracking-wide text-card/60 uppercase">
            Latest release {latest.versionTag} · SHA-256
          </span>
          <code className="mt-1 block font-mono text-[11px] break-all text-safe">{latest.sha256Hash}</code>
        </div>
      )}
      <p className="text-[11px] text-card/50">Maintainer ratings are shown but carry zero weight in scores.</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <HelpfulControl review={review} slug={slug} dark />
        <AuthorControls review={review} slug={slug} dark onEdit={onEdit} />
      </div>
    </article>
  );
}

function DeveloperTile({
  review,
  slug,
  onEdit,
}: {
  review: ReviewInfo;
  slug: string;
  onEdit: () => void;
}) {
  return (
    <article className="tile flex flex-col gap-3 border-l-4 border-l-cta p-5 sm:col-span-2">
      <header className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm">
          <span className="font-semibold">@{review.username}</span>
          <span className="pill bg-ink text-card">{TIER_LABEL[review.tier]}</span>
        </span>
        <span className="flex items-center gap-2">
          <span className="font-mono text-sm font-bold tabular-nums">{avg(review).toFixed(1)}</span>
          <HardwarePopover review={review} />
        </span>
      </header>
      <ContextPills review={review} />
      {review.body && <p className="text-sm whitespace-pre-line text-ink/80">{review.body}</p>}
      <dl className="grid grid-cols-4 gap-2 text-center text-[11px]">
        {(
          [
            ["Perf", review.performanceScore],
            ["Orig", review.originalityScore],
            ["Comp", review.completenessScore],
            ["Setup", review.setupEaseScore],
          ] as const
        ).map(([label, v]) => (
          <div key={label} className="rounded-lg bg-canvas py-1.5">
            <dt className="text-ink/50">{label}</dt>
            <dd className="font-mono font-bold">{v.toFixed(1)}</dd>
          </div>
        ))}
      </dl>
      <footer className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink/50">
        <span className="flex flex-wrap items-center gap-2">
          <HelpfulControl review={review} slug={slug} />
          <AuthorControls review={review} slug={slug} onEdit={onEdit} />
        </span>
        <span>{relativeTime(review.createdAt)}</span>
      </footer>
    </article>
  );
}

function CommunityTile({
  review,
  slug,
  onEdit,
}: {
  review: ReviewInfo;
  slug: string;
  onEdit: () => void;
}) {
  return (
    <article className="tile flex flex-col gap-2 p-4">
      <header className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-semibold">@{review.username}</span>
        <span className="flex items-center gap-1.5">
          <span className="font-mono text-sm font-bold tabular-nums">{avg(review).toFixed(1)}</span>
          <HardwarePopover review={review} />
        </span>
      </header>
      {review.tier === "tier_0_unverified" && (
        <span className="pill w-fit bg-ink/10 text-ink/70">Unverified · 0.4x</span>
      )}
      <ContextPills review={review} />
      {review.body && <p className="line-clamp-4 text-sm whitespace-pre-line text-ink/80">{review.body}</p>}
      <footer className="mt-auto flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink/50">
        <span className="flex flex-wrap items-center gap-2">
          <HelpfulControl review={review} slug={slug} />
          <AuthorControls review={review} slug={slug} onEdit={onEdit} />
        </span>
        <span>{relativeTime(review.createdAt)}</span>
      </footer>
    </article>
  );
}

function FilterPill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`pill cursor-pointer border transition ${
        active ? "border-ink bg-ink text-card" : "border-ink/10 bg-card text-ink/70 hover:border-cta"
      }`}
    >
      {children}
    </button>
  );
}

export function TestimonialWall({
  reviews,
  releases,
  slug,
}: {
  reviews: ReviewInfo[];
  releases: ReleaseInfo[];
  slug: string;
}) {
  const { os: viewerOs } = useUserContext();
  const [os, setOs] = useState<TargetOs | "all">("all");
  const [version, setVersion] = useState<string | "all">("all");
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = reviews.find((r) => r.id === editingId && r.isOwn);

  const osOptions = useMemo(() => {
    const present = [...new Set(reviews.map((r) => r.os))];
    return present.sort((a, b) => (a === viewerOs ? -1 : b === viewerOs ? 1 : a.localeCompare(b)));
  }, [reviews, viewerOs]);
  const versionOptions = releases.filter((rel) => reviews.some((r) => r.releaseId === rel.id));
  const latest = releases.find((r) => r.isLatest);

  const visible = reviews.filter(
    (r) => (os === "all" || r.os === os) && (version === "all" || r.releaseId === version),
  );
  const maintainerNotes = visible.filter((r) => r.isMaintainer);
  const developers = visible.filter(
    (r) => !r.isMaintainer && (r.tier === "tier_2_developer" || r.tier === "tier_3_maintainer"),
  );
  const community = visible.filter(
    (r) => !r.isMaintainer && (r.tier === "tier_1_community" || r.tier === "tier_0_unverified"),
  );

  return (
    <section aria-labelledby="wall-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="wall-heading" className="text-sm font-bold tracking-wide text-ink/70 uppercase">
          Testimonial wall · {visible.length} reviews
        </h2>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter reviews">
          <FilterPill active={os === "all"} onClick={() => setOs("all")}>
            All OS
          </FilterPill>
          {osOptions.map((o) => (
            <FilterPill key={o} active={os === o} onClick={() => setOs(o)}>
              {osShort(o)}
            </FilterPill>
          ))}
          <span className="mx-1 h-4 w-px bg-ink/15" aria-hidden />
          <FilterPill active={version === "all"} onClick={() => setVersion("all")}>
            All versions
          </FilterPill>
          {versionOptions.map((rel) => (
            <FilterPill key={rel.id} active={version === rel.id} onClick={() => setVersion(rel.id)}>
              <span className="font-mono">{rel.versionTag}</span>
            </FilterPill>
          ))}
        </div>
      </div>

      {editing && (
        <ReviewForm
          key={editing.id}
          slug={slug}
          releases={releases.map(({ id, versionTag, isLatest }) => ({ id, versionTag, isLatest }))}
          editing={editing}
          onCancelEdit={() => setEditingId(null)}
        />
      )}

      <div className="grid grid-flow-row-dense grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {maintainerNotes.map((r) => (
          <MaintainerTile key={r.id} review={r} latest={latest} slug={slug} onEdit={() => setEditingId(r.id)} />
        ))}
        {developers.map((r) => (
          <DeveloperTile key={r.id} review={r} slug={slug} onEdit={() => setEditingId(r.id)} />
        ))}
        {community.map((r) => (
          <CommunityTile key={r.id} review={r} slug={slug} onEdit={() => setEditingId(r.id)} />
        ))}
      </div>
      {visible.length === 0 && (
        <p className="tile p-6 text-center text-sm text-ink/60">No reviews match these filters yet.</p>
      )}
    </section>
  );
}
