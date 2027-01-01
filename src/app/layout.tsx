import type { Metadata, Viewport } from "next";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteNotice } from "@/components/SiteNotice";
import { UserContextProvider } from "@/components/providers/UserContextProvider";
import { getSiteSettings } from "@/lib/settings";
import { DEFAULT_SITE_SETTINGS } from "@/lib/validation/schemas";
import { getViewer } from "@/lib/viewer";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Community Review Cutie",
    template: "%s · Community Review Cutie",
  },
  description:
    "Trust-weighted community ratings for fighting game decomps, recomps, ports, mods, and plugins.",
};

export const viewport: Viewport = {
  themeColor: "#E7E3F7",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [viewer, settings] = await Promise.all([getViewer(), getSiteSettings().catch(() => DEFAULT_SITE_SETTINGS)]);
  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col font-sans antialiased">
        <UserContextProvider session={viewer}>
          <SiteHeader session={viewer} />
          <SiteNotice banner={settings.announcementBanner} readOnly={settings.readOnlyMode} />
          {children}
          <SiteFooter />
        </UserContextProvider>
      </body>
    </html>
  );
}
