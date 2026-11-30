"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NotificationBell } from "@/app/_components/notification-bell";
import { OwnerInboxToolbarLink } from "@/app/_components/owner-inbox-toolbar-link";
import { OwnerLocationSwitcher } from "@/app/_components/owner-location-switcher";
import {
  OwnerLeaseRenewalDecisionsBanner,
  OwnerPaymentHoldBanner,
  TenantLeaseRenewalBanner,
  TenantPortalLockBanner,
} from "@/app/_components/workspace-status-banners";
import { GuidedSandboxBanner } from "@/app/_components/guided-sandbox-banner";
import { SandboxScreenTooltip } from "@/app/_components/sandbox-screen-tooltip";
import type { OwnerNavItem } from "@/lib/owner-nav";
import {
  filterOwnerNavForFeatures,
  filterOwnerNavForPermissions,
  filterOwnerNavForPlan,
} from "@/lib/owner-nav";
import { canUseMessaging } from "@/lib/plans";
import { redirectOnUnauthorizedSession, signOutClient } from "@/lib/client-sign-out";

function adminBreadcrumbCurrentPage(_pathname: string) {
  return "Dashboard";
}
import { isLegacyNativeWebShellHint } from "@/lib/capacitor-native";
import { NXRENT_BRAND_NAME, NXRENT_PRODUCT_LINE } from "@/lib/brand";

const ADMIN_BAR_PROFILE_STORAGE_KEY = "nxrent.admin.profileBar";
const OWNER_PORTAL_BAR_STORAGE_KEY = "nxrent.owner.profileBar";
const TENANT_PORTAL_BAR_STORAGE_KEY = "nxrent.tenant.profileBar";

/** Sidebar item; same shape as owner workspace nav (optional nested links under e.g. Tenants). */
type NavItem = OwnerNavItem;

function normalizeNavPath(h: string) {
  return h.replace(/\/$/, "") || "/";
}

/** Nested sidebar links: exact path match, plus `?tab=` when the child href includes a query string. */
function isOwnerNavChildActive(pathname: string, searchParams: { get: (key: string) => string | null }, childHref: string) {
  const pathNorm = normalizeNavPath(pathname.split("?")[0]);
  const q = childHref.indexOf("?");
  const rawPath = q === -1 ? childHref : childHref.slice(0, q);
  const childPath = normalizeNavPath(rawPath.split("?")[0]);
  if (pathNorm !== childPath) return false;
  // Roster hub is not "active" while a renter profile or add-renter flow is open.
  if (childPath === "/tenants" && q === -1) {
    if (searchParams.get("profile") || searchParams.get("add") === "1") return false;
  }
  const curTab = searchParams.get("tab");
  if (q === -1) {
    // Default settings hub — not active when Admin tab is open.
    if (childPath === "/properties/settings") {
      return curTab == null || curTab === "" || curTab === "portal";
    }
    return true;
  }
  const want = new URLSearchParams(childHref.slice(q + 1));
  const tabW = want.get("tab");
  if (tabW == null) return true;
  if (tabW === "account") return curTab == null || curTab === "" || curTab === "account";
  return curTab === tabW;
}

function flatNavSubline(item: NavItem, collapsed: boolean) {
  const sub = item.sub?.trim();
  if (sub && !collapsed) {
    return (
      <span className="standalone-nav-link-body">
        <span className="standalone-nav-text">{item.label}</span>
        <span className="standalone-nav-subline">{sub}</span>
      </span>
    );
  }
  return <span className="standalone-nav-text">{item.label}</span>;
}

function NavIcon({ name }: { name: string }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    xmlns: "http://www.w3.org/2000/svg",
  } as const;

  switch (name) {
    case "overview":
      return (
        <svg {...common}>
          <path
            d="M4 13h7V4H4v9zm9 7h7V11h-7v9zM4 20h7v-5H4v5zm9-9h7V4h-7v7z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "home":
      return (
        <svg {...common}>
          <path
            d="M4 10.5 12 4l8 6.5V19a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8.5z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path
            d="M9 21v-7h6v7"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "payments":
      return (
        <svg {...common}>
          <path
            d="M3 8h18a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path d="M3 12h18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M7 16h3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.85" />
        </svg>
      );
    case "tenants":
      return (
        <svg {...common}>
          <path d="M16 11c1.7 0 3-1.3 3-3s-1.3-3-3-3-3 1.3-3 3 1.3 3 3 3z" stroke="currentColor" strokeWidth="1.8" />
          <path
            d="M6.5 11c1.7 0 3-1.3 3-3S8.2 5 6.5 5s-3 1.3-3 3 1.3 3 3 3z"
            stroke="currentColor"
            strokeWidth="1.8"
            opacity="0.85"
          />
          <path d="M20 20c0-2.8-2.4-5-5.5-5S9 17.2 9 20" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path
            d="M11 20c0-2.3-2-4.2-4.6-4.2S2 17.7 2 20"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            opacity="0.85"
          />
        </svg>
      );
    case "collections":
      return (
        <svg {...common}>
          <path d="M20 7H4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M20 12H4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M20 17H4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M7.5 6.8v10.4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.85" />
        </svg>
      );
    case "documents":
      return (
        <svg {...common}>
          <path
            d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path d="M14 2v6h6" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M9 13h6M9 17h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case "onboarding":
      return (
        <svg {...common}>
          <path d="M8 6h9M8 12h9M8 18h6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path
            d="M4 6.5 5.4 8 7.5 5.5M4 12.5 5.4 14 7.5 11.5M4 18.5 5.4 20 7.5 17.5"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "waitlist":
      return (
        <svg {...common}>
          <path d="M8 7h8M8 12h8M8 17h5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path
            d="M4 5.5C4 4.1 5.1 3 6.5 3h11C18.9 3 20 4.1 20 5.5v13C20 19.9 18.9 21 17.5 21h-11C5.1 21 4 19.9 4 18.5v-13z"
            stroke="currentColor"
            strokeWidth="1.8"
          />
        </svg>
      );
    case "inbox":
      return (
        <svg {...common}>
          <path d="M4 4h16v12H4V4z" stroke="currentColor" strokeWidth="1.8" />
          <path d="M4 16l4 4h8l4-4" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M4 6l8 6 8-6" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" opacity="0.85" />
        </svg>
      );
    case "notif":
      return (
        <svg {...common} aria-hidden>
          <path
            d="M18 8a6 6 0 1 0-12 0c0 7-3 7-3 7h18s-3 0-3-7"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case "reporting":
      return (
        <svg {...common}>
          <path d="M4 19V5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M4 19h16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M7 15l3-4 3 2 4-6" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        </svg>
      );
    case "settings":
      return (
        <svg {...common}>
          <path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z" stroke="currentColor" strokeWidth="1.8" />
          <path
            d="M19.4 15a8.7 8.7 0 0 0 .1-1 8.7 8.7 0 0 0-.1-1l2-1.5-2-3.5-2.4 1a7.7 7.7 0 0 0-1.7-1L15 4H9l-.3 2.5a7.7 7.7 0 0 0-1.7 1l-2.4-1-2 3.5L4.6 13a8.7 8.7 0 0 0-.1 1c0 .3 0 .7.1 1l-2 1.5 2 3.5 2.4-1c.5.4 1.1.7 1.7 1L9 20h6l.3-2.5c.6-.3 1.2-.6 1.7-1l2.4 1 2-3.5-2-1.5z"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinejoin="round"
            opacity="0.9"
          />
        </svg>
      );
    case "support":
      return (
        <svg {...common}>
          <path d="M6 19c0-1.7 1.3-3 3-3h6c1.7 0 3 1.3 3 3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M12 14a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" stroke="currentColor" strokeWidth="1.8" />
          <path d="M4 12v2.5C4 16.4 5.6 18 7.5 18H8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.85" />
        </svg>
      );
    case "admin":
      return (
        <svg {...common}>
          <path d="M4 7h16M4 12h16M4 17h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case "tools":
      return (
        <svg {...common}>
          <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M2 14h4M10 10h4M18 16h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case "user":
      return (
        <svg {...common}>
          <path
            d="M12 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          <path
            d="M5 20.5c1.2-3.2 4.2-5.5 7-5.5s5.8 2.3 7 5.5"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
    case "maintenance":
      return (
        <svg {...common}>
          <path
            d="M14.7 6.3a4 4 0 0 0-5.4 5.4l-5.2 5.2a1.6 1.6 0 0 0 2.3 2.3l5.2-5.2a4 4 0 0 0 5.4-5.4l-2.1 2.1-2.3-2.3 2.1-2.1z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
      );
    case "benefits":
      return (
        <svg {...common}>
          <path
            d="M12 12a3.5 3.5 0 0 0 3.5-3.5C15.5 6.5 13.8 5 12 4c-1.8 1-3.5 2.5-3.5 4.5A3.5 3.5 0 0 0 12 12z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path d="M4 12h16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M12 22V12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path
            d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "properties":
      return (
        <svg {...common}>
          <path
            d="M3 20V8l6-4 6 4v12"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <path
            d="M15 20V11l6-3.5V20"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
            strokeLinecap="round"
            opacity="0.75"
          />
          <path d="M7.5 20v-5h3v5" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        </svg>
      );
    case "locations":
      return (
        <svg {...common}>
          <path
            d="M12 21s7-4.35 7-10a7 7 0 1 0-14 0c0 5.65 7 10 7 10z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="11" r="2.2" fill="currentColor" opacity="0.35" />
        </svg>
      );
    case "renewal":
      return (
        <svg {...common}>
          <path
            d="M8 2v4M16 2v4M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path d="M5 10h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path
            d="M16.5 14.5a3.5 3.5 0 1 0-5.2-3.1M16.5 14.5V11M16.5 14.5h3"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "referrals":
      return (
        <svg {...common}>
          <path
            d="M16 11c1.7 0 3-1.3 3-3s-1.3-3-3-3-3 1.3-3 3 1.3 3 3 3z"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          <path
            d="M7 20v-1.2a4 4 0 0 1 4-4h2a4 4 0 0 1 4 4V20"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path
            d="M12 12V8M10 10l2-2 2 2"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "flags":
      return (
        <svg {...common}>
          <path
            d="M5 21V4M5 4h11l-2 3.5 2 3.5H5"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
      );
    case "menu":
      return (
        <svg {...common}>
          <path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case "logout":
      return (
        <svg {...common}>
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M16 17l5-5-5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M21 12H9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <path d="M5 12h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
  }
}

function iconNameForHref(href: string) {
  if (href === "/dashboard") return "home";
  if (href === "/admin") return "overview";
  if (href === "/analytics" || href.startsWith("/analytics/")) return "reporting";
  if (href.startsWith("/invoices/analytics")) return "reporting";
  if (href.startsWith("/invoices/portfolio")) return "reporting";
  if (href === "/portal") return "home";
  if (href.startsWith("/portal/onboarding")) return "onboarding";
  if (href.startsWith("/portal/renewals")) return "renewal";
  if (href.startsWith("/portal/autopay")) return "payments";
  if (href.startsWith("/onboarding")) return "onboarding";
  if (href.startsWith("/admin/clients")) return "tenants";
  if (href.startsWith("/admin/support")) return "support";
  if (href.startsWith("/admin/notifications")) return "notif";
  if (href.startsWith("/admin/referrals")) return "referrals";
  if (href.startsWith("/admin/feature-flags")) return "flags";
  /** Admin console: match each tool before the generic `/admin/tools` fallback (otherwise every item shows the sliders icon). */
  if (href.startsWith("/admin/tools/collections")) return "collections";
  if (href.startsWith("/admin/tools/work-orders")) return "maintenance";
  if (href.startsWith("/admin/tools/governance") || href.startsWith("/admin/tools/security")) return "reporting";
  if (href.startsWith("/admin/tools/renter-signals")) return "documents";
  if (href.startsWith("/admin/tools/metrics")) return "collections";
  if (href.startsWith("/admin/tools")) return "tools";
  if (href.startsWith("/portal/messages")) return "inbox";
  if (href.startsWith("/portal/documents")) return "documents";
  if (href.startsWith("/maintenance")) return "maintenance";
  if (href.startsWith("/benefits") || href.startsWith("/portal/benefits")) return "benefits";
  if (href.startsWith("/portal/payments")) return "payments";
  if (href.startsWith("/portal/maintenance")) return "maintenance";
  if (href.startsWith("/portal/account")) return "user";
  if (href.startsWith("/workspace-suspended/support")) return "support";
  if (href.startsWith("/workspace-suspended")) return "settings";
  if (href.startsWith("/tenants")) return "tenants";
  if (href.startsWith("/locations")) return "locations";
  if (href.startsWith("/properties/tickets")) return "inbox";
  if (href.startsWith("/properties")) return "properties";
  if (href.startsWith("/agreements")) return "documents";
  if (href.startsWith("/invoices")) return "payments";
  if (href.startsWith("/documents")) return "documents";
  if (href.startsWith("/waitlist")) return "waitlist";
  if (href.startsWith("/notifications")) return "notif";
  if (href.startsWith("/messages")) return "inbox";
  if (href.startsWith("/reporting")) return "reporting";
  if (href.startsWith("/support")) return "support";
  if (href.startsWith("/settings")) return "settings";
  if (href.startsWith("/admin")) return "admin";
  return "default";
}

function adminShortcutActive(pathname: string, href: string) {
  const p = pathname.replace(/\/$/, "") || "/admin";
  const h = href.replace(/\/$/, "") || "/admin";
  if (h === "/admin") return p === "/admin";
  if (h === "/admin/tools") return p === "/admin/tools" || p.startsWith("/admin/tools/");
  return p === h || p.startsWith(`${h}/`);
}

function portalShortcutActive(pathname: string, href: string, home: string) {
  const p = pathname.replace(/\/$/, "") || home;
  const h = href.replace(/\/$/, "") || home;
  if (h === home) return p === home || (home === "/properties" && p.startsWith("/properties"));
  return p === h || p.startsWith(`${h}/`);
}

const OWNER_PORTAL_SHORTCUTS = [
  { href: "/dashboard", label: "Dashboard", icon: "home" as const },
  { href: "/tenants", label: "Renters", icon: "tenants" as const },
  { href: "/invoices", label: "Collections", icon: "collections" as const },
  { href: "/notifications", label: "Notifications", icon: "notif" as const },
];

const PROPERTIES_PORTAL_SHORTCUTS = [
  { href: "/properties", label: "Buildings", icon: "properties" as const },
  { href: "/agreements", label: "Agreements", icon: "documents" as const },
  { href: "/properties/settings?tab=admin", label: "Admin", icon: "settings" as const },
];

const TENANT_PORTAL_SHORTCUTS = [
  { href: "/portal", label: "Overview", icon: "home" as const },
  { href: "/portal/payments", label: "Payments", icon: "payments" as const },
  { href: "/portal/documents", label: "Documents", icon: "documents" as const },
  { href: "/portal/maintenance", label: "Maintenance", icon: "maintenance" as const },
];

export function AppShell({
  role,
  brandLine,
  title,
  subtitle,
  tabs,
  navItems,
  activeHref,
  actions,
  ownerSearchPlaceholder,
  children,
  mainLayout = "default",
  shellVariant = "default",
}: {
  /**
   * Production `/admin` uses `AdminShell` (`app/admin/_components/admin-shell.tsx`), not this
   * component. `role: "admin"` remains for shared sidebar/utility patterns only — do not wire
   * new marketplace admin pages here.
   */
  role: "owner" | "tenant" | "admin";
  /** Second line under the logo; omit for a minimal sidebar. */
  brandLine?: string;
  /** Omit to hide the main page heading (use when the content area already has a clear title). */
  title?: string;
  /** Omit or leave empty to hide the line under the page title. */
  subtitle?: string;
  /** Optional tab strip rendered at the bottom of the page header (standalone-topbar), above the content area. */
  tabs?: React.ReactNode;
  navItems: NavItem[];
  activeHref: string;
  actions?: React.ReactNode;
  /** Owner utility bar search placeholder override (e.g. Inbox page). */
  ownerSearchPlaceholder?: string;
  children: React.ReactNode;
  /** Admin: workspace fills the main column (no canvas padding); content spans full width below the top bar. */
  mainLayout?: "default" | "fullBleed";
  /** Properties product host: Properties tagline, no salon referrals. */
  shellVariant?: "default" | "properties";
}) {
  const isPropertiesShell = shellVariant === "properties";
  void activeHref;
  const isAdmin = role === "admin";
  const hasPortalUtilityBar = !isAdmin && (role === "owner" || role === "tenant");
  const pathname = usePathname();
  const router = useRouter();
  const storageKey = useMemo(() => `nxrent.sidebar.${role}.collapsed`, [role]);
  const [collapsed, setCollapsed] = useState(false);
  const [routePending, setRoutePending] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobileNavPath, setMobileNavPath] = useState<string | null>(null);
  const mobileCloseBtnRef = useRef<HTMLButtonElement>(null);
  const [ownerStanding, setOwnerStanding] = useState<
    "ACTIVE" | "PAYMENT_REQUIRED" | "SUSPENDED" | "CLOSURE_PENDING" | null
  >(null);
  const isNativeApp = isLegacyNativeWebShellHint();
  const currentPath = pathname || "/";
  useEffect(() => {
    const resetId = window.setTimeout(() => setRoutePending(false), 0);
    return () => window.clearTimeout(resetId);
  }, [currentPath]);

  const handleWorkspaceNavigation = useCallback((event: React.MouseEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = event.target as HTMLElement;
    const anchor = target.closest<HTMLAnchorElement>("a[href]");
    if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
    const destination = new URL(anchor.href, window.location.href);
    if (destination.origin !== window.location.origin || destination.pathname === window.location.pathname) return;
    setRoutePending(true);
  }, []);
  const openMobileSidebar = useCallback(() => {
    setMobileNavPath(currentPath);
    setMobileNavOpen(true);
  }, [currentPath]);
  const closeMobileSidebar = useCallback(() => {
    setMobileNavOpen(false);
  }, []);
  const portalHomeHref = isPropertiesShell
    ? "/properties"
    : role === "owner"
      ? "/dashboard"
      : "/portal";
  const portalHomeActive = portalShortcutActive(pathname || "", portalHomeHref, portalHomeHref);
  const effectiveMobileNavOpen = mobileNavOpen && mobileNavPath === currentPath;
  /** Owner nav: nested groups (e.g. Tenants) show children only after clicking the parent row. */
  const [expandedOwnerNavGroup, setExpandedOwnerNavGroup] = useState<string | null>(null);
  const [adminBarProfile, setAdminBarProfile] = useState<{
    name: string | null;
    email: string;
  } | null>(() => {
    if (!isAdmin || typeof window === "undefined") return null;
    try {
      const raw = sessionStorage.getItem(ADMIN_BAR_PROFILE_STORAGE_KEY);
      if (!raw) return null;
      const j = JSON.parse(raw) as { name?: unknown; email?: unknown };
      if (typeof j.email !== "string") return null;
      return {
        email: j.email,
        name: typeof j.name === "string" ? j.name : null,
      };
    } catch {
      return null;
    }
  });
  const [portalBarProfile, setPortalBarProfile] = useState<{
    name: string | null;
    email: string;
    isDemo?: boolean;
    isGuidedSandbox?: boolean;
    sandboxHoursLeft?: number | null;
    sandboxDaysLeft?: number | null;
    sandboxTryProgress?: Record<string, unknown> | null;
    sandboxTooltipsSeen?: string[] | null;
    selectedPlan?: string | null;
    hasStaffWorkspaceAccess?: boolean;
    hasOwnWorkspaceAccess?: boolean;
    isTeamMember?: boolean;
    hasRenterPortalAccess?: boolean;
    workspaceAccessLabel?: string;
    salonName?: string | null;
    permissions?: string[];
    propertiesModuleEnabled?: boolean;
    locations?: Array<{ id: string; name: string }>;
  } | null>(() => {
    if (!hasPortalUtilityBar || typeof window === "undefined") return null;
    const key = role === "owner" ? OWNER_PORTAL_BAR_STORAGE_KEY : TENANT_PORTAL_BAR_STORAGE_KEY;
    try {
      const raw = sessionStorage.getItem(key);
      if (!raw) return null;
      const j = JSON.parse(raw) as {
        name?: unknown;
        email?: unknown;
        isDemo?: unknown;
        isGuidedSandbox?: unknown;
        sandboxHoursLeft?: unknown;
        sandboxDaysLeft?: unknown;
        sandboxTryProgress?: unknown;
        sandboxTooltipsSeen?: unknown;
        selectedPlan?: unknown;
        hasStaffWorkspaceAccess?: unknown;
        hasOwnWorkspaceAccess?: unknown;
        isTeamMember?: unknown;
        hasRenterPortalAccess?: unknown;
        workspaceAccessLabel?: unknown;
        salonName?: unknown;
        permissions?: unknown;
        propertiesModuleEnabled?: unknown;
        locations?: unknown;
      };
      if (typeof j.email !== "string") return null;
      const locations = Array.isArray(j.locations)
        ? j.locations
            .map((row) => {
              if (!row || typeof row !== "object") return null;
              const loc = row as { id?: unknown; name?: unknown };
              if (typeof loc.id !== "string" || typeof loc.name !== "string") return null;
              return { id: loc.id, name: loc.name };
            })
            .filter((row): row is { id: string; name: string } => Boolean(row))
        : undefined;
      return {
        email: j.email,
        name: typeof j.name === "string" ? j.name : null,
        isDemo: j.isDemo === true,
        isGuidedSandbox: j.isGuidedSandbox === true,
        sandboxHoursLeft:
          typeof j.sandboxHoursLeft === "number"
            ? j.sandboxHoursLeft
            : typeof j.sandboxDaysLeft === "number"
              ? j.sandboxDaysLeft
              : null,
        sandboxDaysLeft: typeof j.sandboxDaysLeft === "number" ? j.sandboxDaysLeft : null,
        sandboxTryProgress:
          j.sandboxTryProgress && typeof j.sandboxTryProgress === "object"
            ? (j.sandboxTryProgress as Record<string, unknown>)
            : null,
        sandboxTooltipsSeen: Array.isArray(j.sandboxTooltipsSeen)
          ? j.sandboxTooltipsSeen.filter((s): s is string => typeof s === "string")
          : null,
        selectedPlan: typeof j.selectedPlan === "string" ? j.selectedPlan : null,
        hasStaffWorkspaceAccess: j.hasStaffWorkspaceAccess === true,
        hasOwnWorkspaceAccess: j.hasOwnWorkspaceAccess === true,
        isTeamMember: j.isTeamMember === true,
        hasRenterPortalAccess: j.hasRenterPortalAccess === true,
        workspaceAccessLabel: typeof j.workspaceAccessLabel === "string" ? j.workspaceAccessLabel : undefined,
        salonName: typeof j.salonName === "string" ? j.salonName : null,
        permissions: Array.isArray(j.permissions)
          ? j.permissions.filter((p): p is string => typeof p === "string")
          : undefined,
        propertiesModuleEnabled: j.propertiesModuleEnabled === true,
        locations,
      };
    } catch {
      return null;
    }
  });

  useEffect(() => {
    void (async () => {
      await Promise.resolve();
      try {
        const raw = window.localStorage.getItem(storageKey);
        if (raw === "1") setCollapsed(true);
      } catch {
        // ignore
      }
    })();
  }, [storageKey]);

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, collapsed ? "1" : "0");
    } catch {
      // ignore
    }
  }, [storageKey, collapsed]);

  useEffect(() => {
    if (role !== "owner" && role !== "tenant") return;
    const ping = () => {
      void fetch("/api/session/heartbeat", { method: "POST", credentials: "same-origin" }).catch(() => {});
    };
    ping();
    const id = window.setInterval(ping, 3 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [role]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!effectiveMobileNavOpen) return;
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMobileSidebar();
    };
    window.addEventListener("keydown", onKey);
    const focusId = window.setTimeout(() => mobileCloseBtnRef.current?.focus(), 40);
    return () => {
      document.body.style.overflow = old;
      window.removeEventListener("keydown", onKey);
      window.clearTimeout(focusId);
    };
  }, [effectiveMobileNavOpen, closeMobileSidebar]);

  const autoExpandedOwnerNavGroup = useMemo(() => {
    if (role === "admin" && pathname?.startsWith("/admin/tools")) {
      return "/admin/tools";
    }
    if (role === "owner") {
      if (pathname?.startsWith("/tenants")) return "/tenants";
      if (pathname?.startsWith("/invoices") || pathname === "/analytics" || pathname?.startsWith("/analytics/")) {
        return "/invoices";
      }
      if (pathname?.startsWith("/agreements")) return "/agreements";
      if (pathname?.startsWith("/settings")) return "/settings";
      if (pathname === "/waitlist" || pathname?.startsWith("/salon-page")) return "/waitlist";
      return null;
    }
    if (role === "tenant") {
      if (pathname?.startsWith("/portal/payments") || pathname?.startsWith("/portal/autopay")) {
        return "/portal/payments";
      }
    }
    return null;
  }, [pathname, role]);

  const effectiveExpandedOwnerNavGroup = expandedOwnerNavGroup ?? autoExpandedOwnerNavGroup;

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    async function loadProfile() {
      const res = await fetch("/api/admin/profile", { cache: "no-store" });
      const r = await res.json().catch(() => ({}));
      if (cancelled || !res.ok) return;
      const next = {
        email: typeof r.email === "string" ? r.email : "",
        name: typeof r.name === "string" ? r.name : null,
      };
      setAdminBarProfile(next);
      try {
        sessionStorage.setItem(ADMIN_BAR_PROFILE_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
    }
    void loadProfile();
    function onProfileUpdated() {
      void loadProfile();
    }
    window.addEventListener("nxrent-admin-profile-updated", onProfileUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener("nxrent-admin-profile-updated", onProfileUpdated);
    };
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        const el = document.querySelector<HTMLInputElement>(".admin-utility-search");
        el?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isAdmin]);

  useEffect(() => {
    if (role !== "owner") return;
    const p = (pathname.split("?")[0].replace(/\/$/, "") || "/");
    if (p === "/verify-email" || p.startsWith("/verify-email/")) return;
    if (p === "/account-status" || p.startsWith("/account-status/")) return;
    if (p === "/workspace-suspended" || p.startsWith("/workspace-suspended/")) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(
          `/api/owner/workspace-standing?path=${encodeURIComponent(pathname)}`,
          { cache: "no-store", credentials: "include" },
        );
        const j = (await res.json()) as {
          allowed?: boolean;
          redirectTo?: string | null;
          standing?: string;
          closurePending?: boolean;
          needsEmailVerification?: boolean;
        };
        if (cancelled) return;
        if (!res.ok) {
          if (res.status === 401) {
            setPortalBarProfile(null);
            void redirectOnUnauthorizedSession();
          }
          return;
        }
        if (j.needsEmailVerification && j.redirectTo) {
          router.replace(j.redirectTo);
          return;
        }
        if (
          j.standing === "ACTIVE" ||
          j.standing === "PAYMENT_REQUIRED" ||
          j.standing === "SUSPENDED" ||
          j.standing === "CLOSURE_PENDING"
        ) {
          setOwnerStanding(j.standing);
        }
        if (j.closurePending || j.standing === "CLOSURE_PENDING") {
          const loginPath =
            j.redirectTo === "/login" ? "/login?workspace_closed=1" : j.redirectTo || "/login?workspace_closed=1";
          if (j.allowed === false) {
            router.replace(loginPath);
            return;
          }
        }
        if (j.allowed === false && typeof j.redirectTo === "string" && j.redirectTo) {
          router.replace(j.redirectTo);
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [role, pathname, router]);

  useEffect(() => {
    if (!hasPortalUtilityBar) return;
    const storageKey = role === "owner" ? OWNER_PORTAL_BAR_STORAGE_KEY : TENANT_PORTAL_BAR_STORAGE_KEY;
    let cancelled = false;
    async function loadPortalBarProfile() {
      const url = role === "owner" ? "/api/owner/me" : "/api/tenant/me";
      const res = await fetch(url, { cache: "no-store", credentials: "include" });
      const r = await res.json().catch(() => ({}));
      if (cancelled) return;
      if (!res.ok) {
        if (res.status === 401) {
          setPortalBarProfile(null);
          void redirectOnUnauthorizedSession();
        }
        return;
      }
      const locations = Array.isArray(r.locations)
        ? r.locations
            .map((row: unknown) => {
              if (!row || typeof row !== "object") return null;
              const loc = row as { id?: unknown; name?: unknown };
              if (typeof loc.id !== "string" || typeof loc.name !== "string") return null;
              return { id: loc.id, name: loc.name };
            })
            .filter((row: { id: string; name: string } | null): row is { id: string; name: string } => Boolean(row))
        : undefined;
      const next = {
        email: typeof r.email === "string" ? r.email : "",
        name: typeof r.name === "string" ? r.name : null,
        isDemo: r.isDemo === true,
        isGuidedSandbox: r.isGuidedSandbox === true,
        sandboxHoursLeft:
          typeof r.sandboxHoursLeft === "number"
            ? r.sandboxHoursLeft
            : typeof r.sandboxDaysLeft === "number"
              ? r.sandboxDaysLeft
              : null,
        sandboxDaysLeft: typeof r.sandboxDaysLeft === "number" ? r.sandboxDaysLeft : null,
        sandboxTryProgress:
          r.sandboxTryProgress && typeof r.sandboxTryProgress === "object"
            ? (r.sandboxTryProgress as Record<string, unknown>)
            : null,
        sandboxTooltipsSeen: Array.isArray(r.sandboxTooltipsSeen)
          ? r.sandboxTooltipsSeen.filter((s: unknown): s is string => typeof s === "string")
          : null,
        selectedPlan: typeof r.selectedPlan === "string" ? r.selectedPlan : null,
        hasStaffWorkspaceAccess: r.hasStaffWorkspaceAccess === true,
        hasOwnWorkspaceAccess: r.hasOwnWorkspaceAccess === true,
        isTeamMember: r.isTeamMember === true,
        hasRenterPortalAccess: r.hasRenterPortalAccess === true,
        workspaceAccessLabel:
          typeof r.workspaceAccessLabel === "string" ? r.workspaceAccessLabel : undefined,
        salonName: typeof r.salonName === "string" ? r.salonName : null,
        permissions: Array.isArray(r.permissions)
          ? r.permissions.filter((p: unknown): p is string => typeof p === "string")
          : undefined,
        propertiesModuleEnabled: r.propertiesModuleEnabled === true,
        locations,
      };
      setPortalBarProfile(next);
      try {
        sessionStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // ignore
      }
    }
    void loadPortalBarProfile();
    return () => {
      cancelled = true;
    };
  }, [hasPortalUtilityBar, role]);

  const adminIconLinks = [
    { href: "/admin/support", label: "Notifications & support", icon: "support" as const },
    { href: "mailto:support@nxrent.com", label: "Mail", icon: "inbox" as const },
    { href: "/admin/profile", label: "Profile", icon: "user" as const },
    { href: "/admin/tools", label: "Tools", icon: "tools" as const },
  ];
  /** Labels differ from page `h1`s so the top bar is not a third repeat of “Dashboard” / “Clients”. */
  const adminSectionTabs = [
    { href: "/admin", label: "Overview" },
    { href: "/admin/clients", label: "Workspaces" },
    { href: "/admin/support", label: "Support" },
    { href: "/admin/tools", label: "Tools" },
  ];

  const planAwareNavItems = (() => {
    if (role !== "owner") return navItems;
    const p = portalBarProfile?.selectedPlan;
    let items = p == null || p === "" ? navItems : filterOwnerNavForPlan(p, navItems);
    if (portalBarProfile?.isTeamMember && portalBarProfile.permissions) {
      items = filterOwnerNavForPermissions(new Set(portalBarProfile.permissions), items);
    }
    // Rewrite Properties links to p.nxrent.com after permission gates (hrefs stay relative until then).
    items = filterOwnerNavForFeatures(
      { propertiesModuleEnabled: portalBarProfile?.propertiesModuleEnabled === true },
      items,
    );
    return items;
  })();

  const standingAwareOwnerNavItems = (() => {
    if (role !== "owner") return planAwareNavItems;
    if (ownerStanding !== "SUSPENDED") return planAwareNavItems;
    const supportItem: NavItem = {
      href: "/workspace-suspended/support",
      label: "Support",
      sub: "Contact marketplace staff",
    };
    const accountStatusItem: NavItem = {
      href: "/workspace-suspended",
      label: "Workspace suspended",
      sub: "Restricted access",
    };
    return [supportItem, accountStatusItem];
  })();

  const ownerUtilityShortcuts = useMemo(() => {
    if (role !== "owner") return OWNER_PORTAL_SHORTCUTS;
    if (isPropertiesShell) return PROPERTIES_PORTAL_SHORTCUTS;
    if (ownerStanding === "SUSPENDED") {
      return [
        { href: "/workspace-suspended/support", label: "Support", icon: "support" as const },
        { href: "/workspace-suspended", label: "Status", icon: "settings" as const },
      ];
    }
    const p = portalBarProfile?.selectedPlan;
    if (p == null || p === "") return OWNER_PORTAL_SHORTCUTS;
    if (canUseMessaging(p)) return OWNER_PORTAL_SHORTCUTS;
    return OWNER_PORTAL_SHORTCUTS.filter((s) => s.href !== "/messages");
  }, [role, ownerStanding, portalBarProfile?.selectedPlan, isPropertiesShell]);

  const ownerPath = (pathname.split("?")[0].replace(/\/$/, "") || "/");
  const forceFullSuspendedPage =
    ownerPath === "/workspace-suspended" ||
    ownerPath.startsWith("/workspace-suspended/") ||
    ownerPath === "/workspace-suspended/support" ||
    ownerPath.startsWith("/workspace-suspended/support/");
  const hideOwnerSidebar = role === "owner" && (ownerStanding === "SUSPENDED" || forceFullSuspendedPage);

  const workspaceRoleLabel =
    role === "owner"
      ? portalBarProfile?.workspaceAccessLabel?.trim() || (portalBarProfile?.isTeamMember ? "Staff" : "Owner")
      : "Renter";

  const staffWorkspaceNoticeTitle = portalBarProfile?.salonName?.trim()
    ? `You are viewing ${portalBarProfile.salonName.trim()} as staff`
    : "You are viewing this workspace as staff";

  const { primaryNav, secondaryNav } = useMemo(() => {
    if (isAdmin) return { primaryNav: navItems, secondaryNav: [] as NavItem[] };
    const source = role === "owner" ? standingAwareOwnerNavItems : planAwareNavItems;
    const secondaryHrefs = new Set<string>();
    const primary = source.filter((i) => !secondaryHrefs.has(i.href));
    const secondary = source.filter((i) => secondaryHrefs.has(i.href));
    return { primaryNav: primary, secondaryNav: secondary };
  }, [isAdmin, navItems, role, standingAwareOwnerNavItems, planAwareNavItems]);

  const { workspaceNav, accountNav } = useMemo(() => {
    if (isAdmin) {
      return { workspaceNav: primaryNav, accountNav: [] as NavItem[] };
    }
    if (role === "owner") {
      const accountPaths = new Set(["/settings", "/support"]);
      const workspace: NavItem[] = [];
      const account: NavItem[] = [];
      for (const item of primaryNav) {
        const base = normalizeNavPath(item.href.split("?")[0]);
        if (accountPaths.has(base)) account.push(item);
        else workspace.push(item);
      }
      return { workspaceNav: workspace, accountNav: account };
    }
    if (role === "tenant") {
      const accountPaths = new Set(["/portal/onboarding"]);
      const workspace: NavItem[] = [];
      const account: NavItem[] = [];
      for (const item of primaryNav) {
        const base = normalizeNavPath(item.href.split("?")[0]);
        if (accountPaths.has(base)) account.push(item);
        else workspace.push(item);
      }
      return { workspaceNav: workspace, accountNav: account };
    }
    return { workspaceNav: primaryNav, accountNav: [] as NavItem[] };
  }, [role, isAdmin, primaryNav]);

  const isPortalWorkspaceSidebar = (role === "owner" || role === "tenant") && !isAdmin;
  const portalSidebarEyebrow = brandLine
    ? brandLine
    : isPropertiesShell
      ? "Properties"
      : role === "owner"
        ? NXRENT_PRODUCT_LINE
        : role === "tenant"
          ? "Renter portal"
          : null;

  const adminBreadcrumbPage = useMemo(() => {
    if (!isAdmin) return "";
    return adminBreadcrumbCurrentPage(pathname || "/admin");
  }, [isAdmin, pathname]);

  const hideAdminBreadcrumb = useMemo(() => {
    if (!isAdmin) return false;
    const p = normalizeNavPath(pathname || "");
    return p === "/admin" || p === "/admin/clients";
  }, [isAdmin, pathname]);

  const adminTopbarCompact = isAdmin && !title?.trim() && !subtitle?.trim();

  const saasPortal = !isAdmin && (role === "owner" || role === "tenant");

  return (
    <main
      className={`standalone-shell ${collapsed ? "is-collapsed" : ""} ${effectiveMobileNavOpen ? "is-mobile-nav-open" : ""} ${isNativeApp ? "is-native-app" : ""} ${isAdmin ? "admin-shell" : ""} ${saasPortal ? "saas-portal" : ""} ${role === "owner" ? "owner-salon-shell" : ""} ${role === "tenant" ? "renter-portal-shell" : ""}`.trim()}
      onClick={handleWorkspaceNavigation}
    >
      <div
        className={`pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5 origin-left bg-blue-700 transition-opacity duration-150 motion-reduce:transition-none ${routePending ? "animate-pulse opacity-100" : "opacity-0"}`}
        aria-hidden
      />
      {!hideOwnerSidebar ? (
        <aside
          className={`standalone-sidebar ${collapsed ? "is-collapsed" : ""} ${effectiveMobileNavOpen ? "is-mobile-open" : ""} ${isAdmin ? "admin-sidebar" : ""} ${isPortalWorkspaceSidebar ? "portal-ws-sidebar" : ""}`}
          {...(effectiveMobileNavOpen
            ? {
                role: "dialog" as const,
                "aria-modal": true as const,
                "aria-label": role === "owner" ? "Owner navigation" : role === "tenant" ? "Renter navigation" : "Navigation",
              }
            : {})}
        >
        <div className={`standalone-brand-row${isPortalWorkspaceSidebar ? " portal-ws-brand-row" : ""}`}>
          <Link
            href={isPropertiesShell ? "/properties" : "/"}
            className="standalone-brand"
            title="Home"
          >
          <svg
            width="28"
            height="28"
            viewBox="0 0 100 90"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="shrink-0"
          >
            {/* N */}
            <polygon points="2,4 14,4 14,70 2,70" fill="currentColor" />
            <polygon points="14,4 48,70 36,70 2,4" fill="currentColor" />
            <polygon points="36,4 48,4 48,70 36,70" fill="currentColor" />
            {/* X */}
            <polygon points="56,4 68,4 94,70 82,70" fill="currentColor" />
            <polygon points="82,4 94,4 68,70 56,70" fill="currentColor" />
            {/* X crossbar notch — matches sidebar background */}
            <polygon points="68,32 80,32 80,46 68,46" fill="var(--logo-notch-fill, #070907)" />
          </svg>
          <span>
            <span className="standalone-brand-name">{NXRENT_BRAND_NAME}</span>
            {isPortalWorkspaceSidebar && !collapsed && portalSidebarEyebrow ? (
              <span className="portal-ws-brand-eyebrow">{portalSidebarEyebrow}</span>
            ) : brandLine?.trim() ? (
              <span className="standalone-brand-meta">{brandLine.trim()}</span>
            ) : null}
          </span>
          </Link>

          <button
            ref={mobileCloseBtnRef}
            type="button"
            className="standalone-sidebar-toggle"
            aria-label={
              effectiveMobileNavOpen
                ? "Close menu"
                : collapsed
                  ? "Expand sidebar"
                  : "Collapse sidebar"
            }
            title={
              effectiveMobileNavOpen
                ? "Close menu"
                : collapsed
                  ? "Expand sidebar"
                  : "Collapse sidebar"
            }
            onClick={() => {
              if (typeof window !== "undefined" && window.matchMedia("(max-width: 1024px)").matches) {
                if (effectiveMobileNavOpen) {
                  closeMobileSidebar();
                  return;
                }
                openMobileSidebar();
                return;
              }
              setCollapsed((v) => !v);
            }}
          >
            <span className={`standalone-sidebar-toggle-icon ${collapsed ? "is-collapsed" : ""}`} />
          </button>
        </div>

        <Suspense
          fallback={
            <nav
              className={`standalone-nav ${isAdmin ? "admin-nav" : ""} ${isPortalWorkspaceSidebar ? "portal-ws-nav" : ""}`}
              aria-busy="true"
              aria-label="Loading navigation"
            >
              {!isPortalWorkspaceSidebar ? (
                <div className="standalone-nav-section">{isAdmin ? "Admin navigation" : "Navigate"}</div>
              ) : null}
              <div className="h-24 rounded-xl bg-slate-100/40 mx-1 my-2" />
            </nav>
          }
        >
          <OwnerSidebarNavBody
            isAdmin={isAdmin}
            isPortalWorkspace={isPortalWorkspaceSidebar}
            primaryNav={primaryNav}
            workspaceNav={workspaceNav}
            accountNav={accountNav}
            secondaryNav={secondaryNav}
            pathname={pathname || "/"}
            collapsed={collapsed}
            effectiveExpandedOwnerNavGroup={effectiveExpandedOwnerNavGroup}
            setExpandedOwnerNavGroup={setExpandedOwnerNavGroup}
            router={router}
          />
        </Suspense>

        <div className={`standalone-sidebar-footer${isPortalWorkspaceSidebar ? " portal-ws-sidebar-footer" : ""}`}>
          {role === "owner" && !collapsed && !portalBarProfile?.isTeamMember && !isPropertiesShell ? (
            <Link
              href="/settings?tab=referrals"
              className="portal-ws-sidebar-card portal-ws-sidebar-card--compact portal-ws-sidebar-card--referral"
            >
              <span className="portal-ws-sidebar-card-icon" aria-hidden>
                <NavIcon name="referrals" />
              </span>
              <span className="portal-ws-sidebar-card-body">
                <span className="portal-ws-sidebar-card-title">Referrals</span>
                <span className="portal-ws-sidebar-card-copy">Invite salons, earn credit</span>
              </span>
              <span className="portal-ws-sidebar-card-arrow" aria-hidden>
                {"\u2192"}
              </span>
            </Link>
          ) : null}
          {role === "admin" && !collapsed ? (
            <div className="admin-sidebar-status-card">
              <span className="admin-sidebar-status-dot" aria-hidden />
              <div className="admin-sidebar-status-text">
                <div className="admin-sidebar-status-title">Systems normal</div>
                <div className="admin-sidebar-status-sub">All systems operational</div>
              </div>
            </div>
          ) : null}
        </div>
        </aside>
      ) : null}
      {!hideOwnerSidebar ? (
        <button
          type="button"
          className={`standalone-mobile-backdrop${effectiveMobileNavOpen ? " is-open" : ""}`}
          aria-label="Close menu"
          onClick={closeMobileSidebar}
        />
      ) : null}

      <div className="standalone-main">
        <div
          className={`workspace-canvas ${isAdmin ? "admin-workspace-canvas" : ""} ${
            isAdmin && mainLayout === "fullBleed" ? "admin-canvas-full-bleed" : ""
          }`.trim()}
        >
          {isAdmin ? (
            <div className="admin-utility-bar">
              <div className="admin-utility-left">
                <button
                  type="button"
                  className="admin-mobile-menu-trigger"
                  aria-label={effectiveMobileNavOpen ? "Close navigation menu" : "Open navigation menu"}
                  aria-expanded={effectiveMobileNavOpen}
                  onClick={() => {
                    if (effectiveMobileNavOpen) closeMobileSidebar();
                    else openMobileSidebar();
                  }}
                >
                  <span />
                  <span />
                  <span />
                </button>
                <form action="/admin/clients" method="get" className="admin-utility-search-form">
                  <span className="admin-utility-search-icon" />
                  <input
                    name="q"
                    className="admin-utility-search"
                    placeholder="Search clients, invoices, etc…"
                    aria-label="Search marketplace"
                  />
                  <kbd className="admin-utility-search-kbd" title="Focus search">
                    ⌘ K
                  </kbd>
                </form>
              </div>
              <div className="admin-utility-actions">
                <NotificationBell
                  className="admin-notif-bell"
                  bellHref="/admin/notifications"
                  allNotificationsHref="/admin/notifications"
                />
                <div className="admin-utility-icon-group">
                  {adminIconLinks.map((item) => {
                    const active = item.href.startsWith("mailto:")
                      ? false
                      : adminShortcutActive(pathname || "", item.href);
                    const cls = `admin-icon-button${active ? " is-active" : ""}`;
                    const glyph = (
                      <span className="admin-icon admin-icon--glyph" aria-hidden>
                        <NavIcon name={item.icon} />
                      </span>
                    );
                    if (item.href.startsWith("mailto:")) {
                      return (
                        <a key={item.href} href={item.href} className={cls} aria-label={item.label} title={item.label}>
                          {glyph}
                        </a>
                      );
                    }
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className={cls}
                        aria-label={item.label}
                        title={item.label}
                        aria-current={active ? "page" : undefined}
                      >
                        {glyph}
                      </Link>
                    );
                  })}
                </div>
                <div className="admin-utility-live">
                  <span className="admin-utility-dot" />
                  <span className="admin-utility-text">Systems normal</span>
                </div>
                <Link
                  href="/admin/profile"
                  className="admin-avatar-badge"
                  title="Your profile"
                  aria-label="Your profile — update account"
                >
                  <span className="admin-avatar-circle">
                    {(adminBarProfile?.name?.trim()?.charAt(0) ||
                      adminBarProfile?.email?.charAt(0) ||
                      "S").toUpperCase()}
                  </span>
                  <span className="admin-avatar-meta">
                    <strong>
                      {adminBarProfile?.name?.trim() ||
                        (adminBarProfile?.email ? adminBarProfile.email.split("@")[0] : "") ||
                        "Staff"}
                    </strong>
                    <small>Marketplace staff</small>
                  </span>
                </Link>
                {actions ? <div className="admin-utility-form">{actions}</div> : null}
              </div>
            </div>
          ) : hasPortalUtilityBar ? (
            <div className="admin-shell contents">
              <div className="admin-utility-bar portal-utility-bar portal-utility-bar--centered">
                <div className="admin-utility-left">
                  <button
                    type="button"
                    className="admin-mobile-menu-trigger portal-mobile-menu-trigger"
                    aria-label={effectiveMobileNavOpen ? "Close navigation menu" : "Open navigation menu"}
                    aria-expanded={effectiveMobileNavOpen}
                    onClick={() => {
                      if (effectiveMobileNavOpen) closeMobileSidebar();
                      else openMobileSidebar();
                    }}
                  >
                    <span />
                    <span />
                    <span />
                  </button>
                  <Link
                    href={portalHomeHref}
                    className="portal-mobile-brand"
                    aria-label={role === "owner" ? "NXRENT owner dashboard" : "NXRENT renter portal"}
                  >
                    <span className="portal-mobile-brand__mark">NX</span>
                    <span className="portal-mobile-brand__copy">
                      <strong>{portalBarProfile?.salonName?.trim() || NXRENT_BRAND_NAME}</strong>
                      <small>{role === "owner" ? workspaceRoleLabel : "Renter portal"}</small>
                    </span>
                  </Link>
                  <form
                    action={role === "owner" ? "/tenants" : "/portal"}
                    method="get"
                    className="admin-utility-search-form portal-search-form--kbd"
                  >
                    <span className="admin-utility-search-icon" />
                    <input
                      name="q"
                      className="admin-utility-search"
                      placeholder={
                        role === "owner"
                          ? ownerSearchPlaceholder?.trim() ||
                            (isPropertiesShell
                              ? "Search buildings, tickets…"
                              : "Search renters, invoices…")
                          : "Search"
                      }
                      aria-label={
                        role === "owner"
                          ? isPropertiesShell
                            ? "Search buildings, units, and tickets"
                            : "Search renters, messages, invoices, and workspace"
                          : "Search portal"
                      }
                    />
                    <span className="portal-search-kbd" aria-hidden>
                      ⌘ /
                    </span>
                  </form>
                  {role === "owner" && (portalBarProfile?.locations?.length ?? 0) > 0 ? (
                    <OwnerLocationSwitcher
                      salonName={portalBarProfile?.salonName?.trim() || NXRENT_BRAND_NAME}
                      locations={portalBarProfile?.locations ?? []}
                    />
                  ) : null}
                </div>
                <div className="admin-utility-actions">
                  <Link
                    href={portalHomeHref}
                    className={`admin-icon-button portal-home-mobile-btn${portalHomeActive ? " is-active" : ""}`}
                    aria-label="Home"
                    title="Home"
                    aria-current={portalHomeActive ? "page" : undefined}
                  >
                    <span className="admin-icon admin-icon--glyph" aria-hidden>
                      <NavIcon name={iconNameForHref(portalHomeHref)} />
                    </span>
                  </Link>
                  {role === "tenant" && portalBarProfile?.hasOwnWorkspaceAccess ? (
                    <Link
                      href="/dashboard"
                      className="portal-workspace-access-nav portal-workspace-access-nav--owner"
                      title="You also operate your own salon workspace on NXRENT"
                    >
                      <span className="portal-workspace-access-nav__label">Owner workspace</span>
                      <span className="portal-workspace-access-nav__btn">Dashboard</span>
                    </Link>
                  ) : role === "tenant" && portalBarProfile?.hasStaffWorkspaceAccess ? (
                    <Link
                      href="/dashboard"
                      className="portal-workspace-access-nav portal-workspace-access-nav--staff"
                      title="You also have staff access to this workspace"
                    >
                      <span className="portal-workspace-access-nav__label">Staff access</span>
                      <span className="portal-workspace-access-nav__btn">Workspace dashboard</span>
                    </Link>
                  ) : role === "owner" && portalBarProfile?.isTeamMember ? (
                    portalBarProfile.hasRenterPortalAccess ? (
                      <Link
                        href="/portal"
                        className="portal-workspace-access-nav portal-workspace-access-nav--staff"
                        title={staffWorkspaceNoticeTitle}
                      >
                        <span className="portal-workspace-access-nav__label">Staff workspace</span>
                        <span className="portal-workspace-access-nav__btn">Renter portal</span>
                      </Link>
                    ) : (
                      <div
                        className="portal-workspace-access-nav portal-workspace-access-nav--staff portal-workspace-access-nav--static"
                        title={staffWorkspaceNoticeTitle}
                        aria-label={staffWorkspaceNoticeTitle}
                      >
                        <span className="portal-workspace-access-nav__label">Staff workspace</span>
                      </div>
                    )
                  ) : null}
                  {isPropertiesShell ? (
                    <Link
                      href="/properties/tickets"
                      className={`admin-icon-button${
                        (pathname || "").startsWith("/properties/tickets") ? " is-active" : ""
                      }`}
                      aria-label="Tickets inbox"
                      title="Tickets"
                    >
                      <span className="admin-icon admin-icon--glyph" aria-hidden>
                        <NavIcon name="inbox" />
                      </span>
                    </Link>
                  ) : role === "owner" &&
                    (portalBarProfile?.selectedPlan == null ||
                      portalBarProfile.selectedPlan === "" ||
                      canUseMessaging(portalBarProfile.selectedPlan)) ? (
                    <OwnerInboxToolbarLink pathname={pathname || ""} />
                  ) : role === "owner" ? null : (
                    <Link
                      href="/portal/messages"
                      className={`admin-icon-button${pathname?.startsWith("/portal/messages") ? " is-active" : ""}`}
                      aria-label="Messages"
                      title="Messages"
                    >
                      <span className="admin-icon admin-icon--glyph" aria-hidden>
                        <NavIcon name="inbox" />
                      </span>
                    </Link>
                  )}
                  <NotificationBell
                    className="admin-notif-bell"
                    product={isPropertiesShell ? "properties" : "salon"}
                    inboxHref={
                      isPropertiesShell
                        ? "/properties/tickets"
                        : role === "owner"
                          ? "/messages"
                          : "/portal/messages"
                    }
                    inboxLabel={isPropertiesShell ? "Tickets" : "Open inbox"}
                    allNotificationsHref={
                      role === "owner" ? "/notifications" : "/portal/notifications"
                    }
                  />
                  <button
                    type="button"
                    className="admin-icon-button portal-mobile-logout-btn"
                    aria-label="Sign out"
                    title="Sign out"
                    onClick={() =>
                      void signOutClient({
                        redirectTo: isPropertiesShell ? "/p/owner/login" : "/login",
                      })
                    }
                  >
                    <span className="admin-icon admin-icon--glyph" aria-hidden>
                      <NavIcon name="logout" />
                    </span>
                  </button>
                  <div className="admin-utility-icon-group">
                    {(role === "owner" ? ownerUtilityShortcuts : TENANT_PORTAL_SHORTCUTS).map((item) => {
                      const home = portalHomeHref;
                      const active = portalShortcutActive(pathname || "", item.href, home);
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          className={`admin-icon-button${active ? " is-active" : ""}`}
                          aria-label={item.label}
                          title={item.label}
                          aria-current={active ? "page" : undefined}
                        >
                          <span className="admin-icon admin-icon--glyph" aria-hidden>
                            <NavIcon name={item.icon} />
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                  <div className="admin-utility-live">
                    <span className="admin-utility-dot" />
                    <span className="admin-utility-text">Systems normal</span>
                  </div>
                  <Link
                    href={
                      isPropertiesShell
                        ? "/properties/settings"
                        : role === "owner"
                          ? "/settings"
                          : "/portal/account"
                    }
                    className="admin-avatar-badge"
                    title="Your account"
                    aria-label="Your account — profile and settings"
                  >
                    <span className="admin-avatar-circle">
                      {(portalBarProfile?.name?.trim()?.charAt(0) ||
                        portalBarProfile?.email?.charAt(0) ||
                        (role === "owner" ? "O" : "R")).toUpperCase()}
                    </span>
                    <span className="admin-avatar-meta">
                      <strong>
                        {portalBarProfile?.name?.trim() ||
                          (portalBarProfile?.email
                            ? portalBarProfile.email.split("@")[0]
                            : "") ||
                          (role === "owner" ? workspaceRoleLabel : "Renter")}
                      </strong>
                      <small>{workspaceRoleLabel}</small>
                    </span>
                  </Link>
                  <div className="admin-utility-form">
                    {actions ?? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void signOutClient({
                            redirectTo: isPropertiesShell ? "/p/owner/login" : "/login",
                          });
                        }}
                      >
                        <button type="submit" className="inline-flex h-9 w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-600 transition hover:bg-slate-50">
                          Sign out
                        </button>
                      </form>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {saasPortal && role === "owner" && ownerStanding === "PAYMENT_REQUIRED" ? (
            <OwnerPaymentHoldBanner standing={ownerStanding} />
          ) : null}
          {saasPortal && role === "owner" && ownerStanding !== "SUSPENDED" ? (
            <OwnerLeaseRenewalDecisionsBanner />
          ) : null}
          {saasPortal && role === "tenant" ? <TenantPortalLockBanner /> : null}
          {saasPortal && role === "tenant" ? <TenantLeaseRenewalBanner /> : null}
          {saasPortal && role === "owner" && portalBarProfile?.isGuidedSandbox ? (
            <>
              <GuidedSandboxBanner
                hoursLeft={portalBarProfile.sandboxHoursLeft ?? portalBarProfile.sandboxDaysLeft ?? null}
                tryProgress={portalBarProfile.sandboxTryProgress}
              />
              <SandboxScreenTooltip
                active
                seen={portalBarProfile.sandboxTooltipsSeen}
              />
            </>
          ) : null}
          {saasPortal && portalBarProfile?.isDemo && !portalBarProfile?.isGuidedSandbox ? (
            <div className="demo-inline-banner" role="status">
              <strong>You&apos;re in Demo Mode</strong>
              <span>
                Temporary sandbox account. Live payments are disabled, settings are locked, and demo data expires automatically after 2 hours.
              </span>
            </div>
          ) : null}

          <header
            className={`standalone-topbar ${isAdmin ? `admin-topbar${adminTopbarCompact ? " admin-topbar--compact" : ""}` : ""} ${tabs ? "standalone-topbar-has-tabs" : ""} ${
              !title?.trim() && !subtitle?.trim() ? "standalone-topbar--no-page-title" : ""
            }`.trim()}
          >
            <div>
              {isAdmin && !hideAdminBreadcrumb ? (
                <nav className="admin-breadcrumb-trail" aria-label="Breadcrumb">
                  {adminBreadcrumbPage === "Dashboard" ? (
                    <span className="admin-bc-sole">Dashboard</span>
                  ) : (
                    <>
                      <Link href="/admin">Dashboard</Link>
                      <span className="admin-bc-sep" aria-hidden>
                        ›
                      </span>
                      <span className="admin-bc-current">{adminBreadcrumbPage}</span>
                    </>
                  )}
                </nav>
              ) : null}
              {!isAdmin ? (
                <div className="standalone-topbar-context-row">
                  {!hideOwnerSidebar ? (
                    <button
                      type="button"
                      className="standalone-mobile-nav-trigger"
                      aria-label="Open menu"
                      onClick={() => {
                        if (effectiveMobileNavOpen) {
                          closeMobileSidebar();
                          return;
                        }
                        openMobileSidebar();
                      }}
                    >
                      <span />
                      <span />
                      <span />
                    </button>
                  ) : null}
                  <div className="standalone-topbar-context">
                    NXRENT
                  </div>
                </div>
              ) : null}
              {title?.trim() ? <h1 className="standalone-topbar-title">{title}</h1> : null}
              {subtitle?.trim() ? <p className="standalone-topbar-subtitle">{subtitle}</p> : null}
              {isAdmin ? (
                <nav className="admin-center-tabs" aria-label="Admin sections">
                  {adminSectionTabs.map((item) => {
                    const active = adminShortcutActive(pathname || "", item.href);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className={`admin-center-tab${active ? " is-active" : ""}`}
                        aria-current={active ? "page" : undefined}
                      >
                        {item.label}
                      </Link>
                    );
                  })}
                </nav>
              ) : null}
            </div>
            {!isAdmin && !hasPortalUtilityBar ? (
              <div className="standalone-topbar-actions">
                <NotificationBell
                  product={isPropertiesShell ? "properties" : "salon"}
                  allNotificationsHref={role === "owner" ? "/notifications" : "/portal/notifications"}
                />
                {actions}
              </div>
            ) : null}
            {tabs ? <div className="standalone-topbar-tabs">{tabs}</div> : null}
          </header>

          <section className="standalone-content">
            {saasPortal ? (
              <div
                key={role === "owner" ? pathname : "saas-portal-shell"}
                className="saas-portal-route-chrome"
              >
                {children}
              </div>
            ) : (
              children
            )}
          </section>
        </div>
      </div>
      {!isAdmin && (isNativeApp || role === "owner") ? (
        <nav className="app-mobile-tabbar" aria-label={role === "owner" ? "Owner mobile navigation" : "App navigation"}>
          {(role === "owner" ? ownerUtilityShortcuts : TENANT_PORTAL_SHORTCUTS).map((item) => {
            const home = role === "owner" ? "/dashboard" : "/portal";
            const active = portalShortcutActive(pathname || "", item.href, home);
            return (
              <Link
                key={`mobile-tab-${item.href}`}
                href={item.href}
                className={`app-mobile-tab${active ? " is-active" : ""}`}
                aria-current={active ? "page" : undefined}
              >
                <span className="app-mobile-tab-icon" aria-hidden>
                  <NavIcon name={item.icon} />
                </span>
                <span className="app-mobile-tab-label">{item.label}</span>
              </Link>
            );
          })}
          {role === "owner" ? (
            <button
              type="button"
              className={`app-mobile-tab${effectiveMobileNavOpen ? " is-active" : ""}`}
              aria-label="Open all workspace navigation"
              aria-expanded={effectiveMobileNavOpen}
              onClick={() => {
                if (effectiveMobileNavOpen) closeMobileSidebar();
                else openMobileSidebar();
              }}
            >
              <span className="app-mobile-tab-icon" aria-hidden>
                <NavIcon name="menu" />
              </span>
              <span className="app-mobile-tab-label">More</span>
            </button>
          ) : null}
        </nav>
      ) : null}
      {isAdmin ? (
        <nav className="admin-mobile-tabbar" aria-label="Admin navigation">
          {adminSectionTabs.map((item) => {
            const active = adminShortcutActive(pathname || "", item.href);
            const icon = iconNameForHref(item.href);
            return (
              <Link
                key={`admin-mob-tab-${item.href}`}
                href={item.href}
                className={`admin-mobile-tab${active ? " is-active" : ""}`}
                aria-current={active ? "page" : undefined}
              >
                <span className="admin-mobile-tab-icon" aria-hidden>
                  <NavIcon name={icon} />
                </span>
                <span className="admin-mobile-tab-label">{item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            className="admin-mobile-tab"
            aria-label="Open menu"
            onClick={openMobileSidebar}
          >
            <span className="admin-mobile-tab-icon" aria-hidden>
              <NavIcon name="menu" />
            </span>
            <span className="admin-mobile-tab-label">Menu</span>
          </button>
        </nav>
      ) : null}
    </main>
  );
}

function ownerNavLinkTitle(item: NavItem, collapsed: boolean, includeSubline: boolean) {
  if (!collapsed) return undefined;
  const sub = item.sub?.trim();
  return sub && includeSubline ? `${item.label} — ${sub}` : item.label;
}

type OwnerSidebarNavBodyProps = {
  isAdmin: boolean;
  isPortalWorkspace?: boolean;
  primaryNav: NavItem[];
  workspaceNav: NavItem[];
  accountNav: NavItem[];
  secondaryNav: NavItem[];
  pathname: string;
  collapsed: boolean;
  effectiveExpandedOwnerNavGroup: string | null;
  setExpandedOwnerNavGroup: React.Dispatch<React.SetStateAction<string | null>>;
  router: { push: (href: string) => void; replace: (href: string) => void };
};

type NavRenderCtx = {
  isAdmin: boolean;
  isPortalWorkspace: boolean;
  pathname: string;
  pathNorm: string;
  collapsed: boolean;
  searchParams: { get: (key: string) => string | null };
  effectiveExpandedOwnerNavGroup: string | null;
  setExpandedOwnerNavGroup: React.Dispatch<React.SetStateAction<string | null>>;
  router: { push: (href: string) => void; replace: (href: string) => void };
};

function renderNavItem(item: NavItem, ctx: NavRenderCtx) {
  const {
    isAdmin,
    isPortalWorkspace,
    pathname,
    pathNorm,
    collapsed,
    searchParams,
    effectiveExpandedOwnerNavGroup,
    setExpandedOwnerNavGroup,
    router,
  } = ctx;
  const icon = item.icon?.trim() || iconNameForHref(item.href);

  if (item.children?.length) {
    const parentBase = normalizeNavPath(item.href.split("?")[0]);
    const onParentHub = pathNorm === parentBase;
    const anyChildActive = item.children.some((c) => isOwnerNavChildActive(pathname, searchParams, c.href));
    const parentHubOnlyActive = onParentHub && !anyChildActive;
    // Stay open on the section you're in (child active or auto-expanded), not only after a manual toggle.
    const subOpen = anyChildActive || effectiveExpandedOwnerNavGroup === item.href;
    return (
      <div
        key={item.href}
        className={`standalone-nav-nested${subOpen ? " is-open" : ""}${isPortalWorkspace ? " portal-ws-nav-nested" : ""}`}
      >
        <button
          type="button"
          className={`standalone-nav-link standalone-nav-parent-toggle${parentHubOnlyActive ? " is-active" : ""}${subOpen ? " is-expanded" : ""}${anyChildActive ? " has-active-child" : ""}`}
          title={ownerNavLinkTitle(item, collapsed, !isPortalWorkspace)}
          aria-expanded={subOpen}
          aria-controls={`nav-group-${item.href.replace(/\//g, "-")}`}
          onClick={() => {
            if (collapsed) {
              const dest = item.children?.[0]?.href ?? item.href;
              if (
                dest === "/tenants" &&
                (Boolean(searchParams.get("profile")) || searchParams.get("add") === "1")
              ) {
                router.replace("/tenants");
              } else {
                router.push(dest);
              }
              return;
            }
            // Don't collapse while a child page in this group is active.
            if (anyChildActive) return;
            setExpandedOwnerNavGroup((cur) =>
              (cur ?? effectiveExpandedOwnerNavGroup) === item.href ? null : item.href
            );
          }}
        >
          <span className="standalone-nav-left">
            <span className="standalone-nav-icon" aria-hidden>
              <NavIcon name={icon} />
            </span>
            <span className="standalone-nav-text">{item.label}</span>
          </span>
          <span className={`standalone-nav-chevron${subOpen ? " is-open" : ""}`} aria-hidden />
          {item.badge ? <span className="standalone-nav-badge">{item.badge}</span> : null}
        </button>
        {!collapsed && subOpen ? (
          <div
            id={`nav-group-${item.href.replace(/\//g, "-")}`}
            className={`standalone-nav-children${isPortalWorkspace ? " portal-ws-nav-children" : ""}`}
            role="group"
            aria-label={`${item.label} sections`}
          >
            {item.children.map((child) => {
              const childActive = isOwnerNavChildActive(pathname, searchParams, child.href);
              const clearsTenantProfile =
                child.href === "/tenants" &&
                (Boolean(searchParams.get("profile")) || searchParams.get("add") === "1");
              return (
                <Link
                  key={`${child.href}::${child.label}`}
                  href={child.href}
                  className={`standalone-nav-sublink ${childActive ? "is-active" : ""}`}
                  aria-current={childActive ? "page" : undefined}
                  title={isPortalWorkspace ? child.sub : undefined}
                  onClick={
                    clearsTenantProfile
                      ? (e) => {
                          e.preventDefault();
                          router.replace("/tenants");
                        }
                      : undefined
                  }
                >
                  <span className="standalone-nav-sublink-text">
                    <span className="standalone-nav-sublink-label">{child.label}</span>
                    {!isPortalWorkspace && child.sub ? (
                      <span className="standalone-nav-sublink-sub">{child.sub}</span>
                    ) : null}
                  </span>
                </Link>
              );
            })}
          </div>
        ) : null}
      </div>
    );
  }

  const itemPath = normalizeNavPath(item.href.split("?")[0]);
  const active = isAdmin ? adminShortcutActive(pathname, item.href) : pathNorm === itemPath;
  const hasSubline = Boolean(item.sub?.trim()) && !collapsed && !isPortalWorkspace;
  return (
    <Link
      key={`${item.href}::${item.label}`}
      href={item.href}
      className={`standalone-nav-link${active ? " is-active" : ""}${hasSubline ? " standalone-nav-link--stack" : ""}`}
      title={ownerNavLinkTitle(item, collapsed, !isPortalWorkspace)}
    >
      <span className={`standalone-nav-left${hasSubline ? " standalone-nav-left--stack" : ""}`}>
        <span className="standalone-nav-icon" aria-hidden>
          <NavIcon name={icon} />
        </span>
        {isPortalWorkspace || !item.sub?.trim() || collapsed ? (
          <span className="standalone-nav-text">{item.label}</span>
        ) : (
          flatNavSubline(item, collapsed)
        )}
      </span>
      {item.badge ? <span className="standalone-nav-badge">{item.badge}</span> : null}
    </Link>
  );
}

/** `useSearchParams` is isolated here so `AppShell` can prerender; wrap in `<Suspense>` in the parent. */
function OwnerSidebarNavBody({
  isAdmin,
  isPortalWorkspace = false,
  primaryNav,
  workspaceNav,
  accountNav,
  secondaryNav,
  pathname,
  collapsed,
  effectiveExpandedOwnerNavGroup,
  setExpandedOwnerNavGroup,
  router,
}: OwnerSidebarNavBodyProps) {
  const searchParams = useSearchParams();
  const pathNorm = normalizeNavPath(pathname.split("?")[0] || pathname);

  const ctx: NavRenderCtx = {
    isAdmin,
    isPortalWorkspace,
    pathname,
    pathNorm,
    collapsed,
    searchParams,
    effectiveExpandedOwnerNavGroup,
    setExpandedOwnerNavGroup,
    router,
  };

  if (isPortalWorkspace) {
    return (
      <nav className="standalone-nav portal-ws-nav" aria-label="Portal navigation">
        <div className="portal-ws-nav-group">{workspaceNav.map((item) => renderNavItem(item, ctx))}</div>
        {accountNav.length ? (
          <div className="portal-ws-nav-account">
            <div className="portal-ws-nav-group">{accountNav.map((item) => renderNavItem(item, ctx))}</div>
          </div>
        ) : null}
      </nav>
    );
  }

  return (
    <nav className={`standalone-nav ${isAdmin ? "admin-nav" : ""}`}>
      <div className="standalone-nav-section">{isAdmin ? "Admin navigation" : "Navigate"}</div>
      <div className="standalone-nav-group">
        {primaryNav.map((item) => renderNavItem(item, ctx))}
      </div>

      {!isAdmin && secondaryNav.length ? (
        <>
          <div className="standalone-nav-divider" />
          <div className="standalone-nav-section">Account</div>
          <div className="standalone-nav-group">
            {secondaryNav.map((item) => renderNavItem(item, ctx))}
          </div>
        </>
      ) : null}
    </nav>
  );
}
