import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/PageHeader";
import { SettingsForm } from "@/components/admin/SettingsForm";
import { can } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { loadSiteSettings } from "@/lib/settings";
import { getViewer } from "@/lib/viewer";

export const metadata = { title: "Site settings" };

export default async function SettingsPage() {
  const viewer = (await getViewer())!;
  if (!can(viewer, "settings.edit")) notFound();
  const settings = await loadSiteSettings(db());
  return (
    <>
      <PageHeader
        title="Site settings"
        blurb="Changes apply within about 30 seconds on every server and are recorded in the audit log."
      />
      <SettingsForm key={JSON.stringify(settings)} initial={settings} />
    </>
  );
}
