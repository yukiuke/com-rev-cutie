"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { flagAction } from "@/app/admin/actions";
import type { AdminUserRow } from "@/lib/adminQueries";
import { ROLE_LABEL } from "@/lib/auth/permissions";
import { relativeTime, TIER_LABEL } from "@/lib/format";
import { banLabel, fmtDateTime } from "./format";
import { ActionDialog, Btn, BulkBar, EmptyRow, noteOf, ResultLine, rowClass, Th, useActionRunner, useRowKeys } from "./primitives";
import { UserActions, type UserActionPerms } from "./UserActions";

export function UsersTable({ rows, perms }: { rows: AdminUserRow[]; perms: UserActionPerms }) {
  const router = useRouter();
  const [flagIds, setFlagIds] = useState<string[] | null>(null);
  const { result, run } = useActionRunner();
  const keys = useRowKeys(rows, { onOpen: (u) => router.push(`/admin/users/${u.id}`) });
  const selectable = rows.filter((u) => keys.selected.has(u.id) && u.id !== perms.viewerId).map((u) => u.id);

  return (
    <div className="flex flex-col gap-2">
      <ResultLine result={result} />
      <BulkBar count={keys.selected.size} onClear={keys.clear}>
        <Btn size="sm" disabled={!selectable.length} onClick={() => setFlagIds(selectable)}>
          Flag
        </Btn>
      </BulkBar>
      <div className="tile overflow-x-auto">
        <table className="w-full min-w-[900px] border-collapse text-sm">
          <thead>
            <tr>
              <Th className="w-8">
                <input type="checkbox" aria-label="Select all" checked={keys.allSelected} onChange={keys.toggleAll} className="size-4 accent-ink" />
              </Th>
              <Th>User</Th>
              <Th>Role / tier</Th>
              <Th>Joined</Th>
              <Th>Reviews</Th>
              <Th>State</Th>
              <Th className="text-right">Actions</Th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow cols={7} />}
            {rows.map((u, i) => {
              const ban = banLabel(u.ban);
              return (
                <tr key={u.id} data-row-index={i} onClick={() => keys.setActive(i)} className={rowClass(keys.active === i, keys.selected.has(u.id))}>
                  <td className="px-2 py-2">
                    <input
                      type="checkbox"
                      aria-label={`Select @${u.username}`}
                      checked={keys.selected.has(u.id)}
                      onChange={() => keys.toggle(u.id)}
                      className="size-4 accent-ink"
                    />
                  </td>
                  <td className="px-2 py-2">
                    <Link href={`/admin/users/${u.id}`} className="font-semibold underline-offset-2 hover:underline">
                      @{u.username}
                    </Link>
                    {u.email && <p className="font-mono text-xs text-ink/60">{u.email}</p>}
                  </td>
                  <td className="px-2 py-2">
                    <span className={`pill ${u.role === "user" ? "bg-ink/10 text-ink" : "bg-ink text-card"}`}>{ROLE_LABEL[u.role]}</span>
                    <p className="mt-0.5 text-xs text-ink/60">{TIER_LABEL[u.tier]}</p>
                  </td>
                  <td className="px-2 py-2 text-xs text-ink/70" title={fmtDateTime(u.createdAt)}>
                    {relativeTime(u.createdAt)}
                  </td>
                  <td className="px-2 py-2 font-mono">
                    <Link href={`/admin/reviews?user=${u.id}&status=all`} className="underline-offset-2 hover:underline">
                      {u.reviewCount}
                    </Link>
                  </td>
                  <td className="px-2 py-2">
                    <div className="flex flex-col items-start gap-1">
                      {ban && <span className="pill bg-ink text-card" title={ban}>Banned</span>}
                      {u.openFlags > 0 && <span className="pill bg-lineage text-ink">{u.openFlags} flags</span>}
                      {!ban && !u.openFlags && <span className="text-xs text-ink/50">—</span>}
                    </div>
                  </td>
                  <td className="px-2 py-2">
                    <UserActions user={u} banned={u.ban.active} perms={perms} size="sm" />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {flagIds && (
        <ActionDialog
          open
          onClose={() => setFlagIds(null)}
          title={`Flag ${flagIds.length === 1 ? "user" : `${flagIds.length} users`} for review`}
          fields={[{ name: "note", label: "Note for other moderators", kind: "textarea", maxLength: 1000 }]}
          confirmLabel="Flag"
          onSubmit={(v) => run(() => flagAction({ targetType: "user", targetIds: flagIds, note: noteOf(v.note) }), keys.clear)}
        />
      )}
    </div>
  );
}
