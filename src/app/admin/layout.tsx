import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { sql } from "drizzle-orm";
import { aiReports, moderationFlags, securityReports } from "@db/schema";
import { AdminShell, type NavItem } from "@/components/admin/AdminShell";
import { can, isStaff, ROLE_LABEL } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: { default: "Admin", template: "%s · Admin" }, robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer();
  if (!viewer || !isStaff(viewer.role)) notFound();

  const [badges] = await db().execute<{ flags: number; reports: number; ai_reports: number }>(sql`
    SELECT
      (SELECT COUNT(*)::int FROM ${moderationFlags} WHERE ${moderationFlags.status} = 'open') AS flags,
      (SELECT COUNT(*)::int FROM ${securityReports} WHERE ${securityReports.status} = 'pending_verification') AS reports,
      (SELECT COUNT(*)::int FROM ${aiReports} WHERE ${aiReports.status} = 'pending') AS ai_reports
  `);

  const nav: NavItem[] = [
    { href: "/admin", label: "Overview", key: "o" },
    { href: "/admin/flags", label: "Flags", key: "f", badge: badges?.flags },
    { href: "/admin/reviews", label: "Reviews", key: "r" },
    { href: "/admin/reports", label: "Security reports", key: "s", badge: badges?.reports },
    { href: "/admin/ai-reports", label: "AI reports", key: "d", badge: badges?.ai_reports },
    { href: "/admin/users", label: "Users", key: "u" },
    ...(can(viewer, "game.edit") ? [{ href: "/admin/games", label: "Games", key: "m" }] : []),
    ...(can(viewer, "ip.ban") ? [{ href: "/admin/ip-bans", label: "IP bans", key: "i" }] : []),
    { href: "/admin/audit", label: "Audit log", key: "a" },
    ...(can(viewer, "settings.edit") ? [{ href: "/admin/settings", label: "Site settings", key: "c" }] : []),
  ];

  return (
    <AdminShell nav={nav} roleLabel={ROLE_LABEL[viewer.role]} username={viewer.username}>
      {children}
    </AdminShell>
  );
}
