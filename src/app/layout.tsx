import type { Metadata, Viewport } from "next";
import { auth } from "@/auth";
import { SiteHeader } from "@/components/SiteHeader";
import { UserContextProvider, type ViewerSession } from "@/components/providers/UserContextProvider";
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

async function getViewer(): Promise<ViewerSession | null> {
  try {
    const session = await auth();
    if (!session?.user?.id) return null;
    return { id: session.user.id, username: session.user.username, tier: session.user.tier };
  } catch {
    return null;
  }
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer();
  return (
    <html lang="en">
      <body className="min-h-dvh font-sans antialiased">
        <UserContextProvider session={viewer}>
          <SiteHeader session={viewer} />
          {children}
        </UserContextProvider>
      </body>
    </html>
  );
}
