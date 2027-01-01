import { flatParams, type SearchParams } from "@/components/admin/format";
import { PageHeader } from "@/components/admin/PageHeader";
import { FilterBar, Pager } from "@/components/admin/primitives";
import { ReviewsTable } from "@/components/admin/ReviewsTable";
import { listAdminReviews } from "@/lib/adminQueries";
import { can } from "@/lib/auth/permissions";
import { adminReviewsQuerySchema } from "@/lib/validation/schemas";
import { getViewer } from "@/lib/viewer";

export const metadata = { title: "Reviews" };

export default async function AdminReviewsPage({ searchParams }: { searchParams: SearchParams }) {
  const viewer = (await getViewer())!;
  const query = adminReviewsQuerySchema.parse(await flatParams(searchParams));
  const { rows, hasMore } = await listAdminReviews(query);
  return (
    <>
      <PageHeader
        title="Reviews"
        blurb="Remove reviews that break the rules. Removing one hides it and leaves it out of scoring; restoring it brings both back."
      />
      <FilterBar
        searchPlaceholder="Text, author, or project"
        selects={[
          {
            name: "status",
            label: "Status",
            options: [
              { value: "visible", label: "Visible" },
              { value: "removed", label: "Removed" },
              { value: "all", label: "All" },
            ],
          },
        ]}
        toggles={[{ name: "flagged", label: "Has open flags" }]}
      />
      <ReviewsTable rows={rows} viewerId={viewer.id} canPurge={can(viewer, "review.purge")} />
      <Pager page={query.page} hasMore={hasMore} />
    </>
  );
}
