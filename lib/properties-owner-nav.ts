import type { OwnerNavItem } from "@/lib/owner-nav";

/** Flat nav for Properties — no accordion nesting. */
export const PROPERTIES_PORTAL_OWNER_NAV: OwnerNavItem[] = [
  { href: "/properties", label: "Buildings", icon: "properties" },
  { href: "/properties/tickets", label: "Tickets", icon: "inbox" },
  { href: "/agreements", label: "Agreements", icon: "documents" },
  { href: "/properties/settings?tab=admin", label: "Admin", icon: "settings" },
];
