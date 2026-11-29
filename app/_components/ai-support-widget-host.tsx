"use client";

import { usePathname } from "next/navigation";
import { AiSupportWidget } from "@/app/_components/ai-support-widget";

const BLOCK =
  /^\/(admin|portal|api|login|register|verify-email|book|join-waitlist|sign)(\/|$)/i;

/** Public marketing surfaces only (owner hub mounts its own widget via AppShell). */
export function AiSupportWidgetHost() {
  const pathname = usePathname() || "/";
  if (BLOCK.test(pathname)) return null;
  // Owner workspace pages use AppShell widget
  if (
    /^\/(dashboard|tenants|locations|properties|collections|settings|support|documents|agreements|messages|benefits|waitlist|work-orders|security-deposits)(\/|$)/i.test(
      pathname,
    )
  ) {
    return null;
  }
  return <AiSupportWidget surface="public" />;
}
