import Link from "next/link";
import { AuditList } from "@/components/admin/AuditList";
import { PageHeader } from "@/components/admin/PageHeader";
import { getAdminOverview } from "@/lib/adminQueries";

export const metadata = { title: "Overview" };

function Stat({ href, label, value, urgent }: { href: string; label: string; value: number; urgent?: boolean }) {
  return (
    <Link
      href={href}
      className={`flex flex-col gap-1 rounded-tile p-4 transition focus-visible:ring-2 focus-visible:ring-cta ${
        urgent && value > 0 ? "tile-dark hover:brightness-125" : "tile hover:border-cta"
      }`}
    >
      <span className={`text-xs font-bold uppercase tracking-wide ${urgent && value > 0 ? "text-card/70" : "text-ink/60"}`}>
        {label}
      </span>
      <span className="font-mono text-3xl font-bold">{value}</span>
    </Link>
  );
}

export default async function AdminOverviewPage() {
  const { counts, recent } = await getAdminOverview();
  return (
    <>
      <PageHeader title="Overview" blurb="Queues that need a human, and what staff did recently." />
      <section aria-label="Queues" className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat href="/admin/flags" label="Open flags" value={counts.open_flags} urgent />
        <Stat href="/admin/reports?status=pending_verification" label="Pending reports" value={counts.pending_reports} urgent />
        <Stat href="/admin/reports?status=verified_threat" label="Active threats" value={counts.active_threats} />
        <Stat href="/admin/users?banned=1" label="Banned users" value={counts.active_user_bans} />
        <Stat href="/admin/ip-bans" label="Active IP bans" value={counts.active_ip_bans} />
        <Stat href="/admin/reviews?status=removed" label="Removed reviews" value={counts.removed_reviews} />
        <Stat href="/admin/audit" label="Actions (24h)" value={counts.actions_24h} />
      </section>
      <section aria-labelledby="recent-heading" className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h2 id="recent-heading" className="text-sm font-bold uppercase tracking-wide text-ink/60">
            Recent staff actions
          </h2>
          <Link href="/admin/audit" className="text-sm font-semibold underline-offset-4 hover:underline">
            Full audit log →
          </Link>
        </div>
        <AuditList rows={recent} />
      </section>
    </>
  );
}
