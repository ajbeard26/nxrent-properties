import type { ReactNode } from "react";

export const metadata = {
  title: "Properties · NXRENT",
  description: "NXRENT Properties — property manager workspace on p.nxrent.com",
};

export default function PropertiesPortalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[var(--nx-canvas,#f8fafc)] text-[var(--nx-ink,#0f172a)] antialiased">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_80%_50%_at_50%_-10%,rgba(37,99,235,0.08),transparent_55%)]"
      />
      <div className="relative mx-auto flex min-h-screen w-full max-w-lg flex-col justify-center px-4 py-10 sm:px-6">
        {children}
      </div>
    </div>
  );
}
