import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AuditList } from "@/components/admin/AuditList";
import { fmtDateTime, pill, REPORT_STATUS } from "@/components/admin/format";
import { ReviewsTable } from "@/components/admin/ReviewsTable";
import { UserActions } from "@/components/admin/UserActions";
import { getAdminUser } from "@/lib/adminQueries";
import { can, ROLE_LABEL } from "@/lib/auth/permissions";
import { relativeTime, TIER_LABEL } from "@/lib/format";
import { getViewer } from "@/lib/viewer";

export const metadata = { title: "User" };

function Section({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-bold uppercase tracking-wide text-ink/60">
        {title}
        {count !== undefined && ` (${count})`}
      </h2>
      {children}
    </section>
  );
}

export default async function AdminUserPage({ params }: { params: Promise<{ id: string }> }) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const viewer = (await getViewer())!;
  const canViewIps = can(viewer, "ip.view");
  const detail = await getAdminUser(id.data, { includeIps: canViewIps });
  if (!detail) notFound();
  const { user, bans, activeBan, reviews, reports, flags, audit, ips } = detail;

  return (
    <>
      <Link href="/admin/users" className="text-sm font-medium opacity-70 hover:opacity-100">
        ← All users
      </Link>

      <section className="tile-dark flex flex-wrap items-start justify-between gap-4 p-5">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold">@{user.username}</h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-card/80">
            <span className="pill bg-cta text-ink">{ROLE_LABEL[user.role]}</span>
            <span className="pill bg-safe text-ink">{TIER_LABEL[user.tier]}</span>
            {activeBan && (
              <span className="pill bg-lineage text-ink">
                Banned {activeBan.expiresAt ? `until ${fmtDateTime(activeBan.expiresAt)}` : "permanently"}
              </span>
            )}
          </p>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-sm">
            <dt className="text-card/60">Email</dt>
            <dd className="font-mono">{user.email ?? "—"}</dd>
            <dt className="text-card/60">Joined</dt>
            <dd>{fmtDateTime(user.createdAt)}</dd>
            <dt className="text-card/60">Trust anchor</dt>
            <dd>
              {user.oauthProvider ?? "none"}
              {user.oauthAccountCreatedAt ? ` (account from ${fmtDateTime(user.oauthAccountCreatedAt)})` : ""}
            </dd>
            <dt className="text-card/60">Public repos</dt>
            <dd>{user.publicRepoCount}</dd>
          </dl>
          {activeBan && <p className="mt-2 text-sm">Ban reason: {activeBan.reason}</p>}
        </div>
        <div className="rounded-xl bg-card p-2 text-ink">
          <UserActions
            user={user}
            banned={!!activeBan}
            perms={{ viewerId: viewer.id, canBanStaff: can(viewer, "user.ban_staff"), canGrantRoles: can(viewer, "role.grant") }}
          />
        </div>
      </section>

      <Section title="Reviews" count={reviews.length}>
        <ReviewsTable rows={reviews} viewerId={viewer.id} canPurge={can(viewer, "review.purge")} />
      </Section>

      <div className="grid gap-4 xl:grid-cols-2">
        <Section title="Flags on this account" count={flags.length}>
          {flags.length === 0 ? (
            <p className="tile p-4 text-sm text-ink/60">No flags.</p>
          ) : (
            <ul className="tile divide-y divide-ink/5">
              {flags.map((f) => (
                <li key={f.id} className="px-4 py-2 text-sm">
                  <span className={`pill ${f.status === "open" ? "bg-lineage text-ink" : "bg-ink/10 text-ink"}`}>{f.status}</span>{" "}
                  <span className="text-ink/70">
                    @{f.createdByUsername ?? "deleted"} · {relativeTime(f.createdAt)}
                  </span>
                  {f.note && <p className="mt-0.5 whitespace-pre-wrap">{f.note}</p>}
                  {f.resolutionNote && <p className="mt-0.5 text-xs text-ink/60">Resolution: {f.resolutionNote}</p>}
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Ban history" count={bans.length}>
          {bans.length === 0 ? (
            <p className="tile p-4 text-sm text-ink/60">Never banned.</p>
          ) : (
            <ul className="tile divide-y divide-ink/5">
              {bans.map((b) => (
                <li key={b.id} className="px-4 py-2 text-sm">
                  <span className={b.active ? "pill bg-ink text-card" : "pill bg-ink/10 text-ink"}>{b.active ? "Active" : "Ended"}</span>{" "}
                  {b.reason}
                  <p className="text-xs text-ink/60">
                    by @{b.createdByUsername ?? "?"} on {fmtDateTime(b.createdAt)} ·{" "}
                    {b.expiresAt ? `until ${fmtDateTime(b.expiresAt)}` : "permanent"}
                    {b.revokedAt && ` · lifted by @${b.revokedByUsername ?? "?"} on ${fmtDateTime(b.revokedAt)}`}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Security reports filed" count={reports.length}>
          {reports.length === 0 ? (
            <p className="tile p-4 text-sm text-ink/60">None.</p>
          ) : (
            <ul className="tile divide-y divide-ink/5">
              {reports.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm">
                  <span className={pill(REPORT_STATUS[r.status].tone)}>{REPORT_STATUS[r.status].label}</span>
                  <Link href={`/admin/reports?q=${encodeURIComponent(r.projectSlug)}&status=all`} className="font-medium hover:underline">
                    {r.projectName}
                  </Link>
                  <span className="text-ink/70">{r.behaviorCategory.replace(/_/g, " ")}</span>
                  <span className="ml-auto text-xs text-ink/60">{relativeTime(r.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        {canViewIps && (
          <Section title="Recent IPs" count={ips.length}>
            {ips.length === 0 ? (
              <p className="tile p-4 text-sm text-ink/60">No IPs recorded in the retention window.</p>
            ) : (
              <table className="tile w-full text-sm">
                <tbody>
                  {ips.map((ip) => (
                    <tr key={ip.ip} className="border-t border-ink/5 first:border-0">
                      <td className="px-4 py-1.5 font-mono">{ip.ip}</td>
                      <td className="px-2 py-1.5 text-xs text-ink/70">
                        {ip.events} events · last {relativeTime(ip.lastSeen)}
                      </td>
                      <td className="px-4 py-1.5 text-right">
                        {ip.otherAccounts > 0 ? (
                          <Link
                            href={`/admin/users?q=${encodeURIComponent(ip.ip)}`}
                            className="pill bg-lineage text-ink hover:brightness-105"
                          >
                            {ip.otherAccounts} other account{ip.otherAccounts > 1 ? "s" : ""}
                          </Link>
                        ) : (
                          <span className="text-xs text-ink/50">unique</span>
                        )}
                      </td>
                      <td className="pr-4">
                        <Link
                          href={`/admin/ip-bans?cidr=${encodeURIComponent(ip.ip)}`}
                          className="text-xs font-semibold underline-offset-2 hover:underline"
                        >
                          Ban…
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>
        )}
      </div>

      <Section title="Audit trail (by or about this user)">
        <AuditList rows={audit} />
      </Section>
    </>
  );
}
