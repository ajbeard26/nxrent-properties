"use client";

import type { ReactNode } from "react";
import { PublicShell } from "@/app/_components/public-shell";
import "./marketing.css";

/** Shared chrome for public marketing pages (home, features, industries, pricing). */
export function MarketingShell({
  activeHref,
  homeChrome = false,
  children,
}: {
  activeHref:
    | "/"
    | "/features"
    | "/industries"
    | "/pricing"
    | "/ca"
    | "/login"
    | "/register"
    | "/about"
    | "/compare";
  homeChrome?: boolean;
  children: ReactNode;
}) {
  return (
    <PublicShell activeHref={activeHref} homeChrome={homeChrome}>
      <div className="nx-home2">{children}</div>
    </PublicShell>
  );
}
