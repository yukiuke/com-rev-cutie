"use client";

import Link from "next/link";
import { useState } from "react";
import type { SecurityFlagStatus } from "@db/schema";
import { flagAction, moderateReportAction } from "@/app/admin/actions";
import type { AdminReportRow } from "@/lib/adminQueries";
import { relativeTime, TIER_LABEL } from "@/lib/format";
import type { REPORT_TRANSITIONS } from "@/lib/validation/schemas";
import { fmtDateTime, pill, REPORT_STATUS } from "./format";
import { ActionDialog, Btn, EmptyRow, noteOf, ResultLine, rowClass, Th, useActionRunner, useRowKeys } from "./primitives";

type Transition = (typeof REPORT_TRANSITIONS)[number];

const TRANSITIONS: Record<SecurityFlagStatus, { to: Transition; label: string; primary?: boolean }[]> = {
  pending_verification: [
    { to: "verified_threat", label: "Verify threat", primary: true },
    { to: "false_positive", label: "Dismiss" },
  ],
  verified_threat: [
    { to: "resolved_in_newer_release", label: "Mark resolved", primary: true },
    { to: "false_positive", label: "False positive" },
  ],
  resolved_in_newer_release: [{ to: "pending_verification", label: "Reopen" }],
  false_positive: [{ to: "pending_verification", label: "Reopen" }],
};

export function ReportsTable({
  rows,
  viewerId,
  canReopen,
}: {
  rows: AdminReportRow[];
  viewerId: string;
  canReopen: boolean;
}) {
  const [dialog, setDialog] = useState<{ report: AdminReportRow; to: Transition | "flag"; label: string } | null>(null);
  const { result, run } = useActionRunner();
  const conflict = (r: AdminReportRow) =>
    r.maintainerUserId === viewerId ? "You maintain this project." : r.reporterId === viewerId ? "You filed this report." : null;
  const allowed = (r: AdminReportRow) =>
    TRANSITIONS[r.status].filter((t) => t.to !== "pending_verification" || canReopen);
  const keys = useRowKeys(rows, {
    onOpen: (r) => {
      const t = allowed(r)[0];
      if (t && !conflict(r)) setDialog({ report: r, to: t.to, label: t.label });
    },
  });

  return (
    <div className="flex flex-col gap-2">
      <ResultLine result={result} />
      <div className="tile overflow-x-auto">
        <table className="w-full min-w-[960px] border-collapse text-sm">
          <thead>
            <tr>
              <Th>Filed</Th>
              <Th>Project / release</Th>
              <Th>Reporter</Th>
              <Th>Behavior &amp; evidence</Th>
              <Th>Status</Th>
              <Th className="text-right">Actions</Th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow cols={6} />}
            {rows.map((r, i) => {
              const c = conflict(r);
              const st = REPORT_STATUS[r.status];
              return (
                <tr key={r.id} data-row-index={i} onClick={() => keys.setActive(i)} className={rowClass(keys.active === i, false)}>
                  <td className="px-2 py-2 text-xs whitespace-nowrap text-ink/70" title={fmtDateTime(r.createdAt)}>
                    {relativeTime(r.createdAt)}
                  </td>
                  <td className="px-2 py-2">
                    <Link href={`/p/${r.projectSlug}`} className="font-semibold underline-offset-2 hover:underline">
                      {r.projectName}
                    </Link>
                    <p className="font-mono text-xs text-ink/60">
                      {r.versionTag}
                      {r.releaseIsLatest ? " · latest" : ""}
                    </p>
                  </td>
                  <td className="px-2 py-2">
                    <Link href={`/admin/users/${r.reporterId}`} className="font-medium underline-offset-2 hover:underline">
                      @{r.reporterUsername}
                    </Link>
                    <p className="text-xs text-ink/60">
                      {TIER_LABEL[r.reporterTier]} · weight {r.reviewerWeight.toFixed(2)}
                    </p>
                  </td>
                  <td className="max-w-md px-2 py-2">
                    <p className="font-medium">{r.behaviorCategory.replace(/_/g, " ")}</p>
                    <a
                      href={r.evidenceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block truncate font-mono text-xs underline underline-offset-2"
                    >
                      {r.evidenceUrl}
                    </a>
                    <details className="mt-1">
                      <summary className="line-clamp-1 cursor-pointer text-ink/80">{r.description}</summary>
                      <p className="mt-1 whitespace-pre-wrap">{r.description}</p>
                    </details>
                  </td>
                  <td className="px-2 py-2">
                    <div className="flex flex-col items-start gap-1">
                      <span className={pill(st.tone)}>{st.label}</span>
                      {r.openFlags > 0 && <span className="pill bg-lineage text-ink">{r.openFlags} flags</span>}
                      {r.moderatorNote && (
                        <span className="text-xs text-ink/70">
                          @{r.moderatorUsername ?? "?"}: {r.moderatorNote}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-2 py-2">
                    <div className="flex flex-wrap justify-end gap-1">
                      {c ? (
                        <span className="text-xs text-ink/60">{c}</span>
                      ) : (
                        allowed(r).map((t) => (
                          <Btn
                            key={t.to}
                            size="sm"
                            variant={t.primary ? "primary" : "secondary"}
                            onClick={() => setDialog({ report: r, to: t.to, label: t.label })}
                          >
                            {t.label}
                          </Btn>
                        ))
                      )}
                      <Btn size="sm" variant="ghost" onClick={() => setDialog({ report: r, to: "flag", label: "Flag" })}>
                        Flag
                      </Btn>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {dialog && (
        <ActionDialog
          open
          onClose={() => setDialog(null)}
          title={dialog.to === "flag" ? "Flag report for review" : `${dialog.label}: ${dialog.report.projectName}`}
          description={
            dialog.to === "verified_threat"
              ? "A verified threat lowers the project's Security Trust Index until it's resolved."
              : dialog.to === "pending_verification"
                ? "Reopening puts the report back in the pending queue."
                : undefined
          }
          fields={[
            {
              name: "note",
              label: dialog.to === "flag" ? "Note for other moderators" : "Moderator note",
              kind: "textarea",
              maxLength: dialog.to === "flag" ? 1000 : 500,
            },
          ]}
          confirmLabel={dialog.label}
          onSubmit={(v) =>
            run(() =>
              dialog.to === "flag"
                ? flagAction({ targetType: "security_report", targetIds: [dialog.report.id], note: noteOf(v.note) })
                : moderateReportAction({ reportId: dialog.report.id, status: dialog.to, note: noteOf(v.note) }),
            )
          }
        />
      )}
    </div>
  );
}
