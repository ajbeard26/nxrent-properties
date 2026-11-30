import type { OwnerNavItem } from "@/lib/owner-nav";

/** Slim nav for owners on p.nxrent.com (Properties product only). */
export const PROPERTIES_PORTAL_OWNER_NAV: OwnerNavItem[] = [
  {
    href: "/properties",
    label: "Portfolio",
    icon: "properties",
    children: [
      { href: "/properties", label: "Buildings", sub: "Units & leases" },
      { href: "/properties/tickets", label: "Tickets", sub: "Resident requests" },
      { href: "/properties/settings", label: "Settings", sub: "Portal & API" },
    ],
  },
  {
    href: "/agreements",
    label: "Agreements",
    icon: "documents",
    children: [
      { href: "/agreements", label: "Track", sub: "Lease envelopes" },
      { href: "/agreements/new", label: "New", sub: "From lease or blank" },
    ],
  },
  { href: "/notifications", label: "Notifications", icon: "notif" },
];
