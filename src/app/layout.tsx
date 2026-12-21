import type { Metadata, Viewport } from "next";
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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh font-sans antialiased">{children}</body>
    </html>
  );
}
