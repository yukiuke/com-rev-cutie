import { notFound } from "next/navigation";
import { flatParams, type SearchParams } from "@/components/admin/format";
import { GamesTable } from "@/components/admin/GamesTable";
import { PageHeader } from "@/components/admin/PageHeader";
import { FilterBar, Pager } from "@/components/admin/primitives";
import { listAdminGames } from "@/lib/adminQueries";
import { can } from "@/lib/auth/permissions";
import { adminGamesQuerySchema } from "@/lib/validation/schemas";
import { getViewer } from "@/lib/viewer";

export const metadata = { title: "Games" };

export default async function GamesPage({ searchParams }: { searchParams: SearchParams }) {
  const viewer = (await getViewer())!;
  if (!can(viewer, "game.edit")) notFound();
  const query = adminGamesQuerySchema.parse(await flatParams(searchParams));
  const { rows, hasMore } = await listAdminGames(query);

  return (
    <>
      <PageHeader
        title="Games"
        blurb="Games come from Wikidata (or IGDB) when someone submits a project. Fix titles and platforms, link catalog IDs, add homebrew by hand, and merge duplicates."
      />
      <FilterBar
        searchPlaceholder="Title, slug, platform or Wikidata ID"
        selects={[
          {
            name: "linked",
            label: "Show",
            options: [
              { value: "all", label: "All games" },
              { value: "unlinked", label: "No catalog ID" },
            ],
          },
        ]}
      />
      <GamesTable rows={rows} canMerge={can(viewer, "game.merge")} />
      <Pager page={query.page} hasMore={hasMore} />
    </>
  );
}
