"use client";

import Link from "next/link";
import { useState } from "react";
import { flagAction, purgeReviewsAction, removeReviewsAction, restoreReviewsAction } from "@/app/admin/actions";
import type { AdminReviewRow } from "@/lib/adminQueries";
import { osShort, relativeTime, TIER_LABEL } from "@/lib/format";
import { fmtDateTime } from "./format";
import {
  ActionDialog,
  Btn,
  BulkBar,
  EmptyRow,
  noteOf,
  ResultLine,
  rowClass,
  Th,
  useActionRunner,
  useRowKeys,
  type DialogValues,
} from "./primitives";

type DialogKind = "remove" | "restore" | "flag" | "purge";

export function ReviewsTable({
  rows,
  viewerId,
  canPurge,
}: {
  rows: AdminReviewRow[];
  viewerId: string;
  canPurge: boolean;
}) {
  const [dialog, setDialog] = useState<{ kind: DialogKind; ids: string[] } | null>(null);
  const { result, run } = useActionRunner();
  const conflict = (r: AdminReviewRow) =>
    r.authorId === viewerId
      ? "You wrote this review."
      : r.maintainerUserId === viewerId
        ? "You maintain this project."
        : null;
  const keys = useRowKeys(rows, {
    onOpen: (r) => !conflict(r) && setDialog({ kind: r.removedAt ? "restore" : "remove", ids: [r.id] }),
  });
  const selectedRows = rows.filter((r) => keys.selected.has(r.id));
  const actionable = selectedRows.filter((r) => !conflict(r));
  const open = (kind: DialogKind, ids: string[]) => setDialog({ kind, ids });

  const submit = (kind: DialogKind, ids: string[]) => (v: DialogValues) =>
    run(
      () =>
        kind === "remove"
          ? removeReviewsAction({ reviewIds: ids, reason: String(v.reason ?? "") })
          : kind === "restore"
            ? restoreReviewsAction({ reviewIds: ids, note: noteOf(v.note) })
            : kind === "flag"
              ? flagAction({ targetType: "review", targetIds: ids, note: noteOf(v.note) })
              : purgeReviewsAction({ reviewIds: ids, confirm: "PURGE" }),
      keys.clear,
    );

  const n = dialog?.ids.length ?? 0;
  const noun = n === 1 ? "review" : `${n} reviews`;

  return (
    <div className="flex flex-col gap-2">
      <ResultLine result={result} />
      <BulkBar count={keys.selected.size} onClear={keys.clear}>
        <Btn size="sm" variant="danger" disabled={!actionable.some((r) => !r.removedAt)} onClick={() => open("remove", actionable.filter((r) => !r.removedAt).map((r) => r.id))}>
          Remove
        </Btn>
        <Btn size="sm" disabled={!actionable.some((r) => r.removedAt)} onClick={() => open("restore", actionable.filter((r) => r.removedAt).map((r) => r.id))}>
          Restore
        </Btn>
        <Btn size="sm" onClick={() => open("flag", selectedRows.map((r) => r.id))}>
          Flag
        </Btn>
        {canPurge && (
          <Btn size="sm" variant="danger" disabled={actionable.length === 0} onClick={() => open("purge", actionable.map((r) => r.id))}>
            Purge
          </Btn>
        )}
      </BulkBar>

      <div className="tile overflow-x-auto">
        <table className="w-full min-w-[960px] border-collapse text-sm">
          <thead>
            <tr>
              <Th className="w-8">
                <input type="checkbox" aria-label="Select all" checked={keys.allSelected} onChange={keys.toggleAll} className="size-4 accent-ink" />
              </Th>
              <Th>Posted</Th>
              <Th>Project</Th>
              <Th>Author</Th>
              <Th>Perf / Orig / Comp / Setup</Th>
              <Th>Review</Th>
              <Th>State</Th>
              <Th className="text-right">Actions</Th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow cols={8} />}
            {rows.map((r, i) => {
              const c = conflict(r);
              return (
                <tr
                  key={r.id}
                  data-row-index={i}
                  onClick={() => keys.setActive(i)}
                  className={rowClass(keys.active === i, keys.selected.has(r.id))}
                >
                  <td className="px-2 py-2">
                    <input
                      type="checkbox"
                      aria-label="Select review"
                      checked={keys.selected.has(r.id)}
                      onChange={() => keys.toggle(r.id)}
                      className="size-4 accent-ink"
                    />
                  </td>
                  <td className="px-2 py-2 whitespace-nowrap text-xs text-ink/70" title={fmtDateTime(r.createdAt)}>
                    {relativeTime(r.createdAt)}
                  </td>
                  <td className="px-2 py-2">
                    <Link href={`/p/${r.projectSlug}`} className="font-semibold underline-offset-2 hover:underline">
                      {r.projectName}
                    </Link>
                    <p className="font-mono text-xs text-ink/60">
                      {r.versionTag} · {osShort(r.os)}
                    </p>
                  </td>
                  <td className="px-2 py-2">
                    <Link href={`/admin/users/${r.authorId}`} className="font-medium underline-offset-2 hover:underline">
                      @{r.authorUsername}
                    </Link>
                    <p className="text-xs text-ink/60">{TIER_LABEL[r.authorTier]}</p>
                  </td>
                  <td className="px-2 py-2 font-mono text-xs whitespace-nowrap">
                    {[r.performanceScore, r.originalityScore, r.completenessScore, r.setupEaseScore].map((s) => s.toFixed(1)).join(" / ")}
                  </td>
                  <td className="max-w-md px-2 py-2">
                    {r.body ? (
                      <details>
                        <summary className="line-clamp-2 cursor-pointer">{r.body}</summary>
                        <p className="mt-1 whitespace-pre-wrap">{r.body}</p>
                      </details>
                    ) : (
                      <span className="text-ink/50">No text</span>
                    )}
                    {r.hardwareNotes && <p className="mt-0.5 text-xs text-ink/60">{r.hardwareNotes}</p>}
                  </td>
                  <td className="px-2 py-2">
                    <div className="flex flex-col items-start gap-1">
                      {r.removedAt ? (
                        <span className="pill bg-ink text-card" title={r.removalReason ?? undefined}>
                          Removed
                        </span>
                      ) : (
                        <span className="pill bg-ink/10 text-ink">Visible</span>
                      )}
                      {r.openFlags > 0 && <span className="pill bg-lineage text-ink">{r.openFlags} flag{r.openFlags > 1 ? "s" : ""}</span>}
                      {r.removedAt && (
                        <span className="text-xs text-ink/60">
                          by @{r.removedByUsername ?? "?"}: {r.removalReason}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-2 py-2">
                    <div className="flex flex-wrap justify-end gap-1">
                      {c ? (
                        <span className="text-xs text-ink/60" title="Another moderator has to handle this.">
                          {c}
                        </span>
                      ) : (
                        <>
                          {r.removedAt ? (
                            <Btn size="sm" onClick={() => open("restore", [r.id])}>
                              Restore
                            </Btn>
                          ) : (
                            <Btn size="sm" variant="danger" onClick={() => open("remove", [r.id])}>
                              Remove
                            </Btn>
                          )}
                          {canPurge && (
                            <Btn size="sm" variant="ghost" onClick={() => open("purge", [r.id])}>
                              Purge
                            </Btn>
                          )}
                        </>
                      )}
                      <Btn size="sm" variant="ghost" onClick={() => open("flag", [r.id])}>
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
          onSubmit={submit(dialog.kind, dialog.ids)}
          {...(dialog.kind === "remove"
            ? {
                title: `Remove ${noun}`,
                description: "Removed reviews are hidden from the site and from scoring. You can restore them later.",
                fields: [{ name: "reason", label: "Reason", kind: "textarea", required: true, maxLength: 500 }],
                confirmLabel: "Remove",
                confirmVariant: "danger",
              }
            : dialog.kind === "restore"
              ? {
                  title: `Restore ${noun}`,
                  fields: [{ name: "note", label: "Note", kind: "textarea", maxLength: 500 }],
                  confirmLabel: "Restore",
                }
              : dialog.kind === "flag"
                ? {
                    title: `Flag ${noun} for review`,
                    description: "Flags go to the shared queue so another moderator can take a look.",
                    fields: [{ name: "note", label: "Note for other moderators", kind: "textarea", maxLength: 1000 }],
                    confirmLabel: "Flag",
                  }
                : {
                    title: `Permanently delete ${noun}`,
                    description: "This can't be undone. A snapshot is kept in the audit log.",
                    requireText: "PURGE",
                    confirmLabel: "Delete forever",
                    confirmVariant: "danger",
                  })}
        />
      )}
    </div>
  );
}
