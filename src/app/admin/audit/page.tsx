import { AuditList } from "@/components/admin/AuditList";
import { flatParams, type SearchParams } from "@/components/admin/format";
import { PageHeader } from "@/components/admin/PageHeader";
import { FilterBar, Pager } from "@/components/admin/primitives";
import { listAuditLog } from "@/lib/adminQueries";
import { adminAuditQuerySchema } from "@/lib/validation/schemas";

export const metadata = { title: "Audit log" };

export default async function AuditPage({ searchParams }: { searchParams: SearchParams }) {
  const query = adminAuditQuerySchema.parse(await flatParams(searchParams));
  const { rows, hasMore } = await listAuditLog(query);
  return (
    <>
      <PageHeader
        title="Audit log"
        blurb="Every staff action, newest first. Entries are append-only and can't be edited from the panel."
      />
      <FilterBar searchPlaceholder="Action (e.g. user.ban), staff username, or note" />
      <AuditList rows={rows} />
      <Pager page={query.page} hasMore={hasMore} />
    </>
  );
}
