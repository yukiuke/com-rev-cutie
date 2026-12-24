"use client";

import { useState } from "react";
import type { UserRole } from "@db/schema";
import { banUserAction, flagAction, setRoleAction, unbanUserAction } from "@/app/admin/actions";
import { BAN_DURATION_LABEL, BAN_DURATIONS } from "@/lib/validation/schemas";
import { ActionDialog, Btn, localToIso, noteOf, ResultLine, useActionRunner, type DialogField } from "./primitives";

export interface UserActionPerms {
  viewerId: string;
  canBanStaff: boolean;
  canGrantRoles: boolean;
}

type Kind = "flag" | "ban" | "unban" | "role";

export const BAN_FIELDS: DialogField[] = [
  { name: "reason", label: "Reason (shown to the user)", kind: "textarea", required: true, maxLength: 500 },
  {
    name: "duration",
    label: "Duration",
    kind: "select",
    defaultValue: "7d",
    options: BAN_DURATIONS.map((d) => ({ value: d, label: BAN_DURATION_LABEL[d] })),
  },
  { name: "until", label: "Ban until", kind: "datetime", required: true, showWhen: { field: "duration", equals: "custom" } },
];

export function UserActions({
  user,
  banned,
  perms,
  size = "md",
}: {
  user: { id: string; username: string; role: UserRole };
  banned: boolean;
  perms: UserActionPerms;
  size?: "sm" | "md";
}) {
  const [dialog, setDialog] = useState<Kind | null>(null);
  const [role, setRole] = useState<UserRole>(user.role);
  const { result, run } = useActionRunner();

  if (user.id === perms.viewerId) return <span className="text-xs text-ink/60">This is you.</span>;
  const staffTarget = user.role !== "user";
  const canBan = !staffTarget || perms.canBanStaff;

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap justify-end gap-1">
        <Btn size={size} variant="ghost" onClick={() => setDialog("flag")}>
          Flag
        </Btn>
        {canBan &&
          (banned ? (
            <Btn size={size} onClick={() => setDialog("unban")}>
              Unban
            </Btn>
          ) : (
            <Btn size={size} variant="danger" onClick={() => setDialog("ban")}>
              Ban
            </Btn>
          ))}
        {perms.canGrantRoles && (
          <Btn size={size} onClick={() => setDialog("role")}>
            Role
          </Btn>
        )}
      </div>
      <ResultLine result={result} />

      {dialog === "flag" && (
        <ActionDialog
          open
          onClose={() => setDialog(null)}
          title={`Flag @${user.username} for review`}
          fields={[{ name: "note", label: "Note for other moderators", kind: "textarea", maxLength: 1000 }]}
          confirmLabel="Flag"
          onSubmit={(v) => run(() => flagAction({ targetType: "user", targetIds: [user.id], note: noteOf(v.note) }))}
        />
      )}
      {dialog === "ban" && (
        <ActionDialog
          open
          onClose={() => setDialog(null)}
          title={`Ban @${user.username}`}
          description="Bans sign the user out everywhere and block sign-in and every write until the ban ends."
          fields={[
            ...BAN_FIELDS,
            { name: "removeReviews", label: "Also remove all of their reviews", kind: "checkbox" },
          ]}
          requireText={staffTarget ? user.username : undefined}
          confirmLabel="Ban user"
          confirmVariant="danger"
          onSubmit={(v) =>
            run(() =>
              banUserAction({
                userId: user.id,
                reason: String(v.reason ?? ""),
                duration: v.duration,
                until: v.duration === "custom" ? localToIso(v.until) : undefined,
                removeReviews: v.removeReviews === true,
              }),
            )
          }
        />
      )}
      {dialog === "unban" && (
        <ActionDialog
          open
          onClose={() => setDialog(null)}
          title={`Lift the ban on @${user.username}`}
          fields={[{ name: "note", label: "Note", kind: "textarea", maxLength: 500 }]}
          confirmLabel="Unban"
          onSubmit={(v) => run(() => unbanUserAction({ userId: user.id, note: noteOf(v.note) }))}
        />
      )}
      {dialog === "role" && (
        <ActionDialog
          open
          onClose={() => setDialog(null)}
          title={`Change @${user.username}'s role`}
          description="Moderators can remove reviews, handle flags and reports, and ban regular users. Admins can also manage roles, IP bans and site settings."
          fields={[
            {
              name: "role",
              label: "Role",
              kind: "select",
              defaultValue: role,
              options: [
                { value: "user", label: "User" },
                { value: "moderator", label: "Moderator" },
                { value: "admin", label: "Admin" },
              ],
            },
          ]}
          requireText={user.username}
          confirmLabel="Save role"
          onSubmit={(v) =>
            run(
              () => setRoleAction({ userId: user.id, role: v.role }),
              () => setRole(v.role as UserRole),
            )
          }
        />
      )}
    </div>
  );
}
