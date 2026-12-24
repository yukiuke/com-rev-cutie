import { notFound } from "next/navigation";
import { flatParams, type SearchParams } from "@/components/admin/format";
import { IpBanForm, IpBansTable } from "@/components/admin/IpBans";
import { PageHeader } from "@/components/admin/PageHeader";
import { FilterBar, Pager } from "@/components/admin/primitives";
import { listIpBans } from "@/lib/adminQueries";
import { can } from "@/lib/auth/permissions";
import { env } from "@/lib/env";
import { adminIpBansQuerySchema } from "@/lib/validation/schemas";
import { getViewer } from "@/lib/viewer";

export const metadata = { title: "IP bans" };

export default async function IpBansPage({ searchParams }: { searchParams: SearchParams }) {
  const viewer = (await getViewer())!;
  if (!can(viewer, "ip.ban")) notFound();
  const params = await flatParams(searchParams);
  const query = adminIpBansQuerySchema.parse(params);
  const { rows, hasMore } = await listIpBans(query);
  const { TRUSTED_PROXY_HOPS, IP_RETENTION_DAYS } = env();

  return (
    <>
      <PageHeader
        title="IP bans"
        blurb={`Banned ranges can't sign in or submit anything; browsing still works. Account IPs are kept for ${IP_RETENTION_DAYS} days.`}
      />
      {TRUSTED_PROXY_HOPS === 0 && (
        <p role="alert" className="tile-dark px-4 py-3 text-sm">
          <span className="pill mr-2 bg-lineage text-ink">Not enforced</span>
          TRUSTED_PROXY_HOPS is 0, so the app can&apos;t determine client IPs. IP bans are stored but won&apos;t match
          anyone until it&apos;s set to the number of reverse proxies in front of the app.
        </p>
      )}
      <IpBanForm initialCidr={params.cidr ?? ""} />
      <FilterBar
        selects={[
          {
            name: "status",
            label: "Show",
            options: [
              { value: "active", label: "Active" },
              { value: "all", label: "All, including lifted/expired" },
            ],
          },
        ]}
      />
      <IpBansTable rows={rows} />
      <Pager page={query.page} hasMore={hasMore} />
    </>
  );
}
