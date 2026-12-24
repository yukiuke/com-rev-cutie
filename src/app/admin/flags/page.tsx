import { FlagsTable } from "@/components/admin/FlagsTable";
import { flatParams, type SearchParams } from "@/components/admin/format";
import { PageHeader } from "@/components/admin/PageHeader";
import { FilterBar, Pager } from "@/components/admin/primitives";
import { listAdminFlags } from "@/lib/adminQueries";
import { adminFlagsQuerySchema } from "@/lib/validation/schemas";
import { getViewer } from "@/lib/viewer";

export const metadata = { title: "Flags" };

export default async function AdminFlagsPage({ searchParams }: { searchParams: SearchParams }) {
  const viewer = (await getViewer())!;
  const query = adminFlagsQuerySchema.parse(await flatParams(searchParams));
  const { rows, hasMore } = await listAdminFlags(query);
  return (
    <>
      <PageHeader
        title="Flags"
        blurb="Reviews, users and security reports that staff flagged for a second look. Open flags are listed oldest first."
      />
      <FilterBar
        selects={[
          {
            name: "status",
            label: "Status",
            options: [
              { value: "open", label: "Open" },
              { value: "resolved", label: "Resolved" },
              { value: "dismissed", label: "Dismissed" },
              { value: "all", label: "All" },
            ],
          },
          {
            name: "type",
            label: "Type",
            options: [
              { value: "all", label: "Everything" },
              { value: "review", label: "Reviews" },
              { value: "user", label: "Users" },
              { value: "security_report", label: "Security reports" },
            ],
          },
        ]}
      />
      <FlagsTable rows={rows} viewerId={viewer.id} />
      <Pager page={query.page} hasMore={hasMore} />
    </>
  );
}
