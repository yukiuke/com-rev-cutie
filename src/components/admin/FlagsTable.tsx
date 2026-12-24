"use client";

import Link from "next/link";
import { useState } from "react";
import { resolveFlagsAction } from "@/app/admin/actions";
import type { AdminFlagRow } from "@/lib/adminQueries";
import { relativeTime } from "@/lib/format";
import { fmtDateTime } from "./format";
import { ActionDialog, Btn, BulkBar, EmptyRow, noteOf, ResultLine, rowClass, Th, useActionRunner, useRowKeys } from "./primitives";

const TYPE_LABEL = { review: "Review", user: "User", security_report: "Report" } as const;

export function FlagsTable({ rows, viewerId }: { rows: AdminFlagRow[]; viewerId: string }) {
  const [dialog, setDialog] = useState<{ status: "resolved" | "dismissed"; ids: string[] } | null>(null);
  const { result, run } = useActionRunner();
  const isSelf = (f: AdminFlagRow) => f.targetType === "user" && f.targetId === viewerId;
  const keys = useRowKeys(rows, {
    onOpen: (f) => f.status === "open" && !isSelf(f) && setDialog({ status: "resolved", ids: [f.id] }),
  });
  const actionable = rows.filter((f) => keys.selected.has(f.id) && f.status === "open" && !isSelf(f)).map((f) => f.id);

  return (
    <div className="flex flex-col gap-2">
      <ResultLine result={result} />
      <BulkBar count={keys.selected.size} onClear={keys.clear}>
        <Btn size="sm" variant="primary" disabled={!actionable.length} onClick={() => setDialog({ status: "resolved", ids: actionable })}>
          Resolve
        </Btn>
        <Btn size="sm" disabled={!actionable.length} onClick={() => setDialog({ status: "dismissed", ids: actionable })}>
          Dismiss
        </Btn>
      </BulkBar>
      <div className="tile overflow-x-auto">
        <table className="w-full min-w-[900px] border-collapse text-sm">
          <thead>
            <tr>
              <Th className="w-8">
                <input type="checkbox" aria-label="Select all" checked={keys.allSelected} onChange={keys.toggleAll} className="size-4 accent-ink" />
              </Th>
              <Th>Flagged</Th>
              <Th>Target</Th>
              <Th>Note</Th>
              <Th>Status</Th>
              <Th className="text-right">Actions</Th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow cols={6}>No flags here. Nice.</EmptyRow>}
            {rows.map((f, i) => (
              <tr key={f.id} data-row-index={i} onClick={() => keys.setActive(i)} className={rowClass(keys.active === i, keys.selected.has(f.id))}>
                <td className="px-2 py-2">
                  <input
                    type="checkbox"
                    aria-label="Select flag"
                    checked={keys.selected.has(f.id)}
                    onChange={() => keys.toggle(f.id)}
                    className="size-4 accent-ink"
                  />
                </td>
                <td className="px-2 py-2 text-xs whitespace-nowrap text-ink/70">
                  <span title={fmtDateTime(f.createdAt)}>{relativeTime(f.createdAt)}</span>
                  <p>by @{f.createdByUsername ?? "deleted"}</p>
                </td>
                <td className="max-w-md px-2 py-2">
                  <span className="pill bg-ink/10 text-ink">{TYPE_LABEL[f.targetType]}</span>{" "}
                  {f.target ? (
                    <>
                      {f.target.href ? (
                        <Link href={f.target.href} className="font-semibold underline-offset-2 hover:underline">
                          {f.target.label}
                        </Link>
                      ) : (
                        <span className="font-semibold">{f.target.label}</span>
                      )}
                      {f.target.removed && <span className="pill ml-1 bg-ink text-card">Removed</span>}
                      {f.target.detail && <p className="mt-0.5 line-clamp-3 text-xs text-ink/70">{f.target.detail}</p>}
                    </>
                  ) : (
                    <span className="text-ink/50">Target deleted</span>
                  )}
                </td>
                <td className="max-w-sm px-2 py-2 whitespace-pre-wrap">{f.note ?? <span className="text-ink/50">No note</span>}</td>
                <td className="px-2 py-2">
                  <span className={`pill ${f.status === "open" ? "bg-lineage text-ink" : "bg-ink/10 text-ink"}`}>{f.status}</span>
                  {f.status !== "open" && (
                    <p className="mt-1 text-xs text-ink/60">
                      @{f.resolvedByUsername ?? "?"} {relativeTime(f.resolvedAt)}
                      {f.resolutionNote ? `: ${f.resolutionNote}` : ""}
                    </p>
                  )}
                </td>
                <td className="px-2 py-2">
                  <div className="flex justify-end gap-1">
                    {f.status === "open" &&
                      (isSelf(f) ? (
                        <span className="text-xs text-ink/60">This flag is about you.</span>
                      ) : (
                        <>
                          <Btn size="sm" variant="primary" onClick={() => setDialog({ status: "resolved", ids: [f.id] })}>
                            Resolve
                          </Btn>
                          <Btn size="sm" onClick={() => setDialog({ status: "dismissed", ids: [f.id] })}>
                            Dismiss
                          </Btn>
                        </>
                      ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {dialog && (
        <ActionDialog
          open
          onClose={() => setDialog(null)}
          title={`${dialog.status === "resolved" ? "Resolve" : "Dismiss"} ${dialog.ids.length === 1 ? "flag" : `${dialog.ids.length} flags`}`}
          description={
            dialog.status === "resolved"
              ? "Resolve once you've acted on the target (removed it, banned the user...)."
              : "Dismiss when nothing needs doing."
          }
          fields={[{ name: "note", label: "Resolution note", kind: "textarea", maxLength: 1000 }]}
          confirmLabel={dialog.status === "resolved" ? "Resolve" : "Dismiss"}
          onSubmit={(v) => run(() => resolveFlagsAction({ flagIds: dialog.ids, status: dialog.status, note: noteOf(v.note) }), keys.clear)}
        />
      )}
    </div>
  );
}
