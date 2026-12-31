"use client";

import Link from "next/link";
import { useState } from "react";
import type { AiReportStatus } from "@db/schema";
import { moderateAiReportAction } from "@/app/admin/actions";
import type { AdminAiReportRow } from "@/lib/adminQueries";
import { relativeTime, TIER_LABEL } from "@/lib/format";
import { fmtDateTime, pill } from "./format";
import { ActionDialog, Btn, EmptyRow, noteOf, ResultLine, rowClass, Th, useActionRunner, useRowKeys } from "./primitives";

const STATUS: Record<AiReportStatus, { label: string; tone: "caution" | "safe" | "neutral" }> = {
  pending: { label: "Pending", tone: "caution" },
  confirmed: { label: "Confirmed", tone: "safe" },
  rejected: { label: "Rejected", tone: "neutral" },
};

export function AiReportsTable({ rows, viewerId }: { rows: AdminAiReportRow[]; viewerId: string }) {
  const [dialog, setDialog] = useState<{ report: AdminAiReportRow; status: "confirmed" | "rejected"; label: string } | null>(
    null,
  );
  const { result, run } = useActionRunner();
  const conflict = (r: AdminAiReportRow) =>
    r.maintainerUserId === viewerId ? "You maintain this project." : r.reporterId === viewerId ? "You filed this report." : null;
  const keys = useRowKeys(rows, {
    onOpen: (r) => {
      if (r.status === "pending" && !conflict(r)) setDialog({ report: r, status: "confirmed", label: "Confirm" });
    },
  });

  return (
    <div className="flex flex-col gap-2">
      <ResultLine result={result} />
      <div className="tile overflow-x-auto">
        <table className="w-full min-w-[800px] border-collapse text-sm">
          <thead>
            <tr>
              <Th>Filed</Th>
              <Th>Project</Th>
              <Th>Reporter</Th>
              <Th>Note</Th>
              <Th>Status</Th>
              <Th className="text-right">Actions</Th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow cols={6} />}
            {rows.map((r, i) => {
              const c = conflict(r);
              const st = STATUS[r.status];
              return (
                <tr key={r.id} data-row-index={i} onClick={() => keys.setActive(i)} className={rowClass(keys.active === i, false)}>
                  <td className="px-2 py-2 text-xs whitespace-nowrap text-ink/70" title={fmtDateTime(r.createdAt)}>
                    {relativeTime(r.createdAt)}
                  </td>
                  <td className="px-2 py-2">
                    <Link href={`/p/${r.projectSlug}`} className="font-semibold underline-offset-2 hover:underline">
                      {r.projectName}
                    </Link>
                  </td>
                  <td className="px-2 py-2">
                    <Link href={`/admin/users/${r.reporterId}`} className="font-medium underline-offset-2 hover:underline">
                      @{r.reporterUsername}
                    </Link>
                    <p className="text-xs text-ink/60">{TIER_LABEL[r.reporterTier]}</p>
                  </td>
                  <td className="max-w-md px-2 py-2">
                    <details>
                      <summary className="line-clamp-1 cursor-pointer text-ink/80">{r.note}</summary>
                      <p className="mt-1 whitespace-pre-wrap">{r.note}</p>
                    </details>
                  </td>
                  <td className="px-2 py-2">
                    <div className="flex flex-col items-start gap-1">
                      <span className={pill(st.tone)}>{st.label}</span>
                      {r.resolverUsername && (
                        <span className="text-xs text-ink/70">@{r.resolverUsername}</span>
                      )}
                    </div>
                  </td>
                  <td className="px-2 py-2">
                    <div className="flex flex-wrap justify-end gap-1">
                      {r.status !== "pending" ? null : c ? (
                        <span className="text-xs text-ink/60">{c}</span>
                      ) : (
                        <>
                          <Btn
                            size="sm"
                            variant="primary"
                            onClick={() => setDialog({ report: r, status: "confirmed", label: "Confirm" })}
                          >
                            Confirm
                          </Btn>
                          <Btn
                            size="sm"
                            variant="secondary"
                            onClick={() => setDialog({ report: r, status: "rejected", label: "Reject" })}
                          >
                            Reject
                          </Btn>
                        </>
                      )}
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
          title={`${dialog.label}: ${dialog.report.projectName}`}
          description={
            dialog.status === "confirmed"
              ? "Confirming adds the AI-Assisted tag. A disclosed tag cannot be removed by this flow."
              : "Rejecting leaves the tag off."
          }
          fields={[{ name: "note", label: "Moderator note", kind: "textarea", maxLength: 500 }]}
          confirmLabel={dialog.label}
          onSubmit={(v) =>
            run(() => moderateAiReportAction({ reportId: dialog.report.id, status: dialog.status, note: noteOf(v.note) }))
          }
        />
      )}
    </div>
  );
}
