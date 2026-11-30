/** Owner portal sidebar: shared across dashboard, tenants, invoices, etc. */

import type { OwnerPermissionKey } from "@/lib/owner-permission-options";
import {
  canUseAutopay,
  canUseBulkInvoicing,
  canUseExpiryAlerts,
  canUseLateFees,
  canUseAgreementEnvelopes,
  canUseBenefitsClub,
  canUseMessaging,
  canUseMultiLocationReporting,
  canUseRenewals,
  canUseWaitlist,
  isGrowthPlus,
} from "@/lib/plans";
import { propertiesPortalHref } from "@/lib/site-urls";

type OwnerNavChild = {
  href: string;
  label: string;
  /** Short line under the label (sidebar sub-menu). */
  sub?: string;
};

export type OwnerNavItem = {
  href: string;
  label: string;
  /** Short line under the label (sidebar), same idea as `OwnerNavChild.sub`. */
  sub?: string;
  badge?: string;
  /** Optional NavIcon name; falls back to href-based mapping in AppShell. */
  icon?: string;
  children?: OwnerNavChild[];
};

export const OWNER_WORKSPACE_NAV: OwnerNavItem[] = [
  { href: "/dashboard", label: "Overview" },
  { href: "/onboarding", label: "Workspace setup" },
  {
    href: "/tenants",
    label: "Renters",
    children: [
      { href: "/tenants", label: "Roster" },
      { href: "/tenants/onboarding", label: "Renter milestones" },
      { href: "/tenants/renewals", label: "Renewals" },
      { href: "/tenants/alerts", label: "Alerts" },
    ],
  },
  { href: "/locations", label: "Locations" },
  {
    href: "/properties",
    label: "Properties",
    children: [
      { href: "/properties", label: "Portfolio", sub: "Buildings, fees & units" },
      { href: "/properties/settings", label: "Settings", sub: "Portal & API" },
    ],
  },
  { href: "/invoices", label: "Billing & payments" },
  { href: "/waitlist", label: "Waitlist" },
  {
    href: "/documents",
    label: "Documents",
    children: [
      { href: "/documents", label: "Vault", sub: "Files & expiry" },
      { href: "/agreements", label: "Agreements", sub: "E-sign & templates" },
    ],
  },
  { href: "/messages", label: "Inbox" },
  { href: "/benefits", label: "Benefits" },
  {
    href: "/settings",
    label: "Settings",
    children: [
      { href: "/settings?tab=account", label: "Workspace" },
      { href: "/settings/team", label: "Team & roles" },
      { href: "/settings/automations", label: "Automations" },
      { href: "/settings/email-templates", label: "Email templates" },
      { href: "/settings/workspace-activity", label: "Activity" },
    ],
  },
  { href: "/support", label: "Support" },
];

const OWNER_NAV_CHILD_PLAN: Partial<Record<string, (plan: string | null | undefined) => boolean>> = {
  "/waitlist": canUseWaitlist,
  "/tenants/renewals": canUseRenewals,
  "/tenants/alerts": canUseExpiryAlerts,
  "/agreements": canUseAgreementEnvelopes,
  "/invoices/queue": canUseMessaging,
  "/invoices/bill-renters": canUseBulkInvoicing,
  "/invoices/late-fees": canUseLateFees,
  "/invoices/reports": isGrowthPlus,
  "/invoices/analytics": isGrowthPlus,
  "/invoices/portfolio": canUseMultiLocationReporting,
  "/invoices/autopay": canUseAutopay,
};

/** Minimum permission to show a top-level or nested nav href. Omitted = always visible in workspace. */
const OWNER_NAV_PERMISSION: Partial<Record<string, OwnerPermissionKey | OwnerPermissionKey[]>> = {
  "/tenants": "tenants.read",
  "/tenants/onboarding": "tenants.read",
  "/tenants/renewals": "tenants.read",
  "/tenants/alerts": "tenants.read",
  "/locations": "settings.read",
  "/properties": "properties.read",
  "/properties/tickets": "properties.read",
  "/properties/settings": "properties.settings",
  "/invoices": "invoices.read",
  "/waitlist": "tenants.read",
  "/documents": "settings.read",
  "/agreements": "tenants.read",
  /** Inbox merges messages + repairs; show when either capability is granted. */
  "/messages": ["messages.read", "maintenance.read"],
  "/maintenance": "maintenance.read",
  "/settings": "settings.read",
  "/settings?tab=account": "settings.read",
  "/settings/team": "team.read",
  "/settings/automations": "settings.read",
  "/settings/email-templates": "settings.read",
  "/settings/workspace-activity": "settings.read",
};

function pathKey(href: string) {
  return href.split("#")[0];
}

function hasNavPermission(
  permissions: ReadonlySet<string> | null | undefined,
  href: string,
): boolean {
  if (!permissions) return true;
  const need = OWNER_NAV_PERMISSION[pathKey(href)];
  if (!need) return true;
  if (Array.isArray(need)) return need.some((key) => permissions.has(key));
  return permissions.has(need);
}

const OWNER_NAV_ITEM_PLAN: Partial<Record<string, (plan: string | null | undefined) => boolean>> = {
  "/waitlist": canUseWaitlist,
  "/messages": canUseMessaging,
  "/benefits": canUseBenefitsClub,
};

export type OwnerNavFeatureFlags = {
  propertiesModuleEnabled?: boolean;
};

const OWNER_NAV_ITEM_FEATURE: Partial<Record<string, (flags: OwnerNavFeatureFlags) => boolean>> = {
  "/properties": (flags) => Boolean(flags.propertiesModuleEnabled),
};

const OWNER_NAV_CHILD_FEATURE: Partial<Record<string, (flags: OwnerNavFeatureFlags) => boolean>> = {
  "/properties": (flags) => Boolean(flags.propertiesModuleEnabled),
  "/properties/tickets": (flags) => Boolean(flags.propertiesModuleEnabled),
  "/properties/settings": (flags) => Boolean(flags.propertiesModuleEnabled),
};

function rewritePropertiesNavHref(href: string): string {
  if (!href.startsWith("/properties")) return href;
  return propertiesPortalHref(href);
}

/** Hide Properties (and similar) when the platform-admin feature flag is off for this workspace. */
export function filterOwnerNavForFeatures(
  flags: OwnerNavFeatureFlags | null | undefined,
  items: OwnerNavItem[],
): OwnerNavItem[] {
  const f = flags ?? {};
  return items
    .map((item) => {
      const itemGate = OWNER_NAV_ITEM_FEATURE[item.href];
      if (itemGate && !itemGate(f)) {
        return null;
      }
      if (!item.children?.length) {
        return item.href.startsWith("/properties")
          ? { ...item, href: rewritePropertiesNavHref(item.href) }
          : item;
      }
      const children = item.children
        .filter((c) => {
          const gate = OWNER_NAV_CHILD_FEATURE[c.href];
          return !gate || gate(f);
        })
        .map((c) =>
          c.href.startsWith("/properties") ? { ...c, href: rewritePropertiesNavHref(c.href) } : c,
        );
      if (children.length === 0) {
        return null;
      }
      const nextHref = item.href.startsWith("/properties")
        ? rewritePropertiesNavHref(item.href)
        : item.href;
      return { ...item, href: nextHref, children };
    })
    .filter((v): v is OwnerNavItem => v != null);
}

/** Sidebar items the current plan does not include are removed so owners are not sent to upgrade-only pages from the main nav. */
export function filterOwnerNavForPlan(plan: string | null | undefined, items: OwnerNavItem[]): OwnerNavItem[] {
  return items
    .map((item) => {
      const itemGate = OWNER_NAV_ITEM_PLAN[item.href];
      if (itemGate && !itemGate(plan)) {
        return null;
      }
      if (!item.children?.length) {
        return item;
      }
      const children = item.children.filter((c) => {
        const gate = OWNER_NAV_CHILD_PLAN[c.href];
        return !gate || gate(plan);
      });
      if (children.length === 0) {
        return null;
      }
      return { ...item, children };
    })
    .filter((v): v is OwnerNavItem => v != null);
}

/** Hide nav destinations the signed-in team member cannot access. */
export function filterOwnerNavForPermissions(
  permissions: ReadonlySet<string> | null | undefined,
  items: OwnerNavItem[],
): OwnerNavItem[] {
  if (!permissions) return items;
  return items
    .map((item) => {
      if (!hasNavPermission(permissions, item.href)) {
        return null;
      }
      if (!item.children?.length) {
        return item;
      }
      const children = item.children.filter((c) => hasNavPermission(permissions, c.href));
      if (children.length === 0) {
        return null;
      }
      return { ...item, children };
    })
    .filter((v): v is OwnerNavItem => v != null);
}
