import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./salon-theme.css";
import "./owner-portal.css";
import "./nx-workspace-surface.css";
import "./saas-portal.css";
import { getMarketplaceBaseUrl } from "@/lib/site-urls";
import {
  NXRENT_BRAND_NAME,
  NXRENT_LOGO_LOCKUP_PATH,
  NXRENT_PRODUCT_LINE,
  NXRENT_TAGLINE,
  NXRENT_TITLE_DEFAULT,
} from "@/lib/brand";
import { MotionProvider } from "@/app/motion-provider";
import { HistorySecurityGuard } from "@/app/_components/history-security-guard";

const siteUrl = getMarketplaceBaseUrl();

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: NXRENT_TITLE_DEFAULT,
    template: `%s · ${NXRENT_BRAND_NAME}`,
  },
  description: `${NXRENT_TAGLINE} ${NXRENT_PRODUCT_LINE} — buildings, leases, tickets, and agreements.`,
  applicationName: NXRENT_BRAND_NAME,
  icons: {
    icon: [{ url: "/favicon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/nxrent-email-logo-square.png", sizes: "900x900", type: "image/png" }],
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: siteUrl,
    siteName: `${NXRENT_BRAND_NAME} ${NXRENT_PRODUCT_LINE}`,
    title: NXRENT_TITLE_DEFAULT,
    description: NXRENT_TAGLINE,
    images: [{ url: NXRENT_LOGO_LOCKUP_PATH, width: 1000, height: 500 }],
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8fafc" },
    { media: "(prefers-color-scheme: dark)", color: "#0f172a" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[var(--nx-canvas,#f8fafc)] text-[var(--nx-ink,#0f172a)] antialiased">
        <MotionProvider>
          <HistorySecurityGuard />
          {children}
        </MotionProvider>
      </body>
    </html>
  );
}
