import type { UserRole } from "@db/schema";

export const PERMISSIONS = [
  "admin.access",
  "audit.view",
  "review.remove",
  "review.restore",
  "review.purge",
  "flag.create",
  "flag.resolve",
  "report.moderate",
  "report.reopen",
  "ai.moderate",
  "user.ban",
  "user.ban_staff",
  "ip.view",
  "ip.ban",
  "role.grant",
  "settings.edit",
  "game.edit",
  "game.merge",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const MODERATOR: readonly Permission[] = [
  "admin.access",
  "audit.view",
  "review.remove",
  "review.restore",
  "flag.create",
  "flag.resolve",
  "report.moderate",
  "ai.moderate",
  "user.ban",
  "game.edit",
];

const GRANTS: Record<UserRole, ReadonlySet<Permission>> = {
  user: new Set(),
  moderator: new Set(MODERATOR),
  admin: new Set(PERMISSIONS),
};

export const ROLE_LABEL: Record<UserRole, string> = {
  user: "User",
  moderator: "Moderator",
  admin: "Admin",
};

export function isStaff(role: UserRole | null | undefined): boolean {
  return role === "moderator" || role === "admin";
}

export function can(subject: { role: UserRole } | null | undefined, perm: Permission): boolean {
  return !!subject && GRANTS[subject.role].has(perm);
}
