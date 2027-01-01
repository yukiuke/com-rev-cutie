import { flatParams, type SearchParams } from "@/components/admin/format";
import { PageHeader } from "@/components/admin/PageHeader";
import { FilterBar, Pager } from "@/components/admin/primitives";
import { UsersTable } from "@/components/admin/UsersTable";
import { listAdminUsers } from "@/lib/adminQueries";
import { can } from "@/lib/auth/permissions";
import { adminUsersQuerySchema } from "@/lib/validation/schemas";
import { getViewer } from "@/lib/viewer";

export const metadata = { title: "Users" };

export default async function AdminUsersPage({ searchParams }: { searchParams: SearchParams }) {
  const viewer = (await getViewer())!;
  const canSearchIp = can(viewer, "ip.view");
  const query = adminUsersQuerySchema.parse(await flatParams(searchParams));
  const { rows, hasMore } = await listAdminUsers(query, { canSearchIp });
  return (
    <>
      <PageHeader title="Users" blurb="Open a user to see their full history, linked IPs and past bans." />
      <FilterBar
        searchPlaceholder={canSearchIp ? "Username, email, or IP / CIDR" : "Username or email"}
        selects={[
          {
            name: "role",
            label: "Role",
            options: [
              { value: "all", label: "Everyone" },
              { value: "user", label: "Users" },
              { value: "staff", label: "Staff" },
              { value: "moderator", label: "Moderators" },
              { value: "admin", label: "Admins" },
            ],
          },
        ]}
        toggles={[{ name: "banned", label: "Currently banned" }]}
      />
      <UsersTable
        rows={rows}
        perms={{ viewerId: viewer.id, canBanStaff: can(viewer, "user.ban_staff"), canGrantRoles: can(viewer, "role.grant") }}
      />
      <Pager page={query.page} hasMore={hasMore} />
    </>
  );
}
