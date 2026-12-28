import { AiReportsTable } from "@/components/admin/AiReportsTable";
import { flatParams, type SearchParams } from "@/components/admin/format";
import { PageHeader } from "@/components/admin/PageHeader";
import { FilterBar, Pager } from "@/components/admin/primitives";
import { listAdminAiReports } from "@/lib/adminQueries";
import { adminAiReportsQuerySchema } from "@/lib/validation/schemas";
import { getViewer } from "@/lib/viewer";

export const metadata = { title: "AI reports" };

export default async function AdminAiReportsPage({ searchParams }: { searchParams: SearchParams }) {
  const viewer = (await getViewer())!;
  const query = adminAiReportsQuerySchema.parse(await flatParams(searchParams));
  const { rows, hasMore } = await listAdminAiReports(query);
  return (
    <>
      <PageHeader
        title="AI reports"
        blurb="Community reports that a project used meaningful AI assistance. Confirming adds the tag. Pending reports are not public."
      />
      <FilterBar
        searchPlaceholder="Project, reporter, or note"
        selects={[
          {
            name: "status",
            label: "Status",
            options: [
              { value: "pending", label: "Pending" },
              { value: "confirmed", label: "Confirmed" },
              { value: "rejected", label: "Rejected" },
              { value: "all", label: "All" },
            ],
          },
        ]}
      />
      <AiReportsTable rows={rows} viewerId={viewer.id} />
      <Pager page={query.page} hasMore={hasMore} />
    </>
  );
}
