import { flatParams, type SearchParams } from "@/components/admin/format";
import { PageHeader } from "@/components/admin/PageHeader";
import { FilterBar, Pager } from "@/components/admin/primitives";
import { ReportsTable } from "@/components/admin/ReportsTable";
import { listAdminReports } from "@/lib/adminQueries";
import { can } from "@/lib/auth/permissions";
import { adminReportsQuerySchema } from "@/lib/validation/schemas";
import { getViewer } from "@/lib/viewer";

export const metadata = { title: "Security reports" };

export default async function AdminReportsPage({ searchParams }: { searchParams: SearchParams }) {
  const viewer = (await getViewer())!;
  const query = adminReportsQuerySchema.parse(await flatParams(searchParams));
  const { rows, hasMore } = await listAdminReports(query);
  return (
    <>
      <PageHeader
        title="Security reports"
        blurb="Check each report's sandbox evidence before verifying it. A verified threat lowers the project's trust index until it's marked resolved, or a newer release scans clean."
      />
      <FilterBar
        searchPlaceholder="Project, reporter, or description"
        selects={[
          {
            name: "status",
            label: "Status",
            options: [
              { value: "open", label: "Open (pending + threats)" },
              { value: "pending_verification", label: "Pending" },
              { value: "verified_threat", label: "Verified threats" },
              { value: "resolved_in_newer_release", label: "Resolved" },
              { value: "false_positive", label: "False positives" },
              { value: "all", label: "All" },
            ],
          },
        ]}
      />
      <ReportsTable rows={rows} viewerId={viewer.id} canReopen={can(viewer, "report.reopen")} />
      <Pager page={query.page} hasMore={hasMore} />
    </>
  );
}
