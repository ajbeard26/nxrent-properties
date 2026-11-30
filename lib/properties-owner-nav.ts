import type { OwnerNavItem } from "@/lib/owner-nav";

/** Properties owner sidebar — Agreements keeps a submenu; Tickets is not listed. */
export const PROPERTIES_PORTAL_OWNER_NAV: OwnerNavItem[] = [
  { href: "/properties", label: "Buildings", icon: "properties" },
  {
    href: "/agreements",
    label: "Agreements",
    icon: "documents",
    children: [
      { href: "/agreements", label: "Track", sub: "Lease envelopes" },
      { href: "/agreements/templates", label: "Templates", sub: "Reusable wording" },
      { href: "/agreements/new", label: "New", sub: "From template" },
    ],
  },
  {
    href: "/properties/settings?tab=admin",
    label: "Admin",
    icon: "settings",
  },
];
