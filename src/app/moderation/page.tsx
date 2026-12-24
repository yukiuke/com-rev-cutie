import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ModerationActions } from "@/components/moderation/ModerationActions";
import { relativeTime, TIER_LABEL, TONE_PILL } from "@/lib/format";
import { listModerationQueue, type ModerationQueueItem } from "@/lib/queries";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Moderation" };
export const dynamic = "force-dynamic";

function ReportCard({ report, viewerId }: { report: ModerationQueueItem; viewerId: string }) {
  const conflict =
    report.maintainerUserId === viewerId
      ? "You maintain this project, so another moderator has to review it."
      : report.reporterId === viewerId
        ? "You filed this report, so another moderator has to review it."
        : null;
  const verified = report.status === "verified_threat";

  return (
    <li className="tile flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <Link href={`/p/${report.projectSlug}`} className="font-semibold underline-offset-4 hover:underline">
            {report.projectName}
          </Link>
          <p className="font-mono text-xs text-ink/70">
            {report.versionTag}
            {report.releaseIsLatest ? " · latest" : ""}
          </p>
        </div>
        <span className={`pill ${verified ? TONE_PILL.danger : TONE_PILL.caution}`}>
          {verified ? "Verified threat" : "Pending"}
        </span>
      </div>

      <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
        <dt className="font-semibold">Behavior</dt>
        <dd>{report.behaviorCategory.replace(/_/g, " ")}</dd>
        <dt className="font-semibold">Reporter</dt>
        <dd>
          @{report.reporterUsername} · {TIER_LABEL[report.reporterTier]} · weight {report.reviewerWeight.toFixed(2)} (
          {Math.round(50 * report.reviewerWeight)} trust points if verified)
        </dd>
        <dt className="font-semibold">Filed</dt>
        <dd>{relativeTime(report.createdAt)}</dd>
        <dt className="font-semibold">Evidence</dt>
        <dd className="min-w-0 truncate">
          <a
            href={report.evidenceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-mono text-xs underline underline-offset-2"
          >
            {report.evidenceUrl}
          </a>
        </dd>
      </dl>

      <p className="whitespace-pre-wrap text-sm">{report.description}</p>

      {report.moderatorNote && (
        <p className="text-xs text-ink/70">
          Moderator note ({relativeTime(report.moderatedAt)}): {report.moderatorNote}
        </p>
      )}

      {conflict ? (
        <p className="text-xs font-semibold text-ink/70">{conflict}</p>
      ) : (
        <ModerationActions reportId={report.id} slug={report.projectSlug} status={report.status} />
      )}
    </li>
  );
}

function Section({
  id,
  title,
  blurb,
  reports,
  viewerId,
}: {
  id: string;
  title: string;
  blurb: string;
  reports: ModerationQueueItem[];
  viewerId: string;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <div>
        <h2 id={id} className="text-sm font-bold uppercase tracking-wide text-ink/60">
          {title} ({reports.length})
        </h2>
        <p className="text-xs text-ink/70">{blurb}</p>
      </div>
      {reports.length === 0 ? (
        <p className="tile p-4 text-sm text-ink/70">Nothing here.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {reports.map((r) => (
            <ReportCard key={r.id} report={r} viewerId={viewerId} />
          ))}
        </ul>
      )}
    </section>
  );
}

export default async function ModerationPage() {
  const viewer = await getViewer();
  if (!viewer?.isModerator) notFound();

  const queue = await listModerationQueue();
  const pending = queue.filter((r) => r.status === "pending_verification");
  const threats = queue.filter((r) => r.status === "verified_threat");

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-6">
      <Link href="/" className="text-sm font-medium opacity-70 hover:opacity-100">
        ← Back to the hub
      </Link>

      <section className="tile-dark p-6">
        <h1 className="text-2xl font-bold">Security report moderation</h1>
        <p className="mt-1 text-sm text-card/70">
          Check each report&apos;s sandbox evidence before verifying it. A verified threat lowers the project&apos;s
          Security Trust Index until you mark it resolved, or until a newer release scans clean on VirusTotal.
        </p>
      </section>

      <Section
        id="pending-heading"
        title="Pending"
        blurb="Oldest first. These don't affect any score yet."
        reports={pending}
        viewerId={viewer.id}
      />
      <Section
        id="threats-heading"
        title="Active threats"
        blurb="These currently lower the project's trust index."
        reports={threats}
        viewerId={viewer.id}
      />
    </main>
  );
}
