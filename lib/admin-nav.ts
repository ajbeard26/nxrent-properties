/** Sections under /admin/tools/[section] plus shared metadata for the tools hub. */
export type AdminToolsSection =
  | "growth"
  | "queues"
  | "metrics"
  | "finance"
  | "work-orders"
  | "workspace-standing"
  | "email"
  | "platform"
  | "billing"
  | "ambassadors"
  | "collections"
  | "renter-signals"
  | "governance"
  | "security"
  | "signup-registry"
  | "snapshots"
  | "system"
  | "crons"
  | "staff";

export const ADMIN_TOOLS_SECTION_META: Record<
  AdminToolsSection,
  {
    title: string;
    subtitle: string;
    /** When true, tools shell skips body AdminPageIntro (top bar already shows title). */
    hidePageIntro?: boolean;
  }
> = {
  growth: {
    title: "Best Growth Path",
    subtitle: "Owner lead pipeline, outreach, follow-ups, and demos.",
  },
  queues: {
    title: "Ops desk",
    subtitle: "Priority queues, workspace standing, and signup operations.",
  },
  metrics: {
    title: "Metrics",
    subtitle: "Fast marketplace totals: workspaces, renters, invoices, Connect, and 7-day signups.",
  },
  finance: {
    title: "Finance",
    subtitle: "Plan cash, accrued charges, expenses, and tax reporting.",
  },
  "work-orders": {
    title: "Work orders",
    subtitle: "Open maintenance requests grouped by workspace and location.",
  },
  "workspace-standing": {
    title: "Ops desk",
    subtitle: "Redirects to the merged ops desk.",
  },
  email: { title: "Email & SMS", subtitle: "Delivery setup, test sends, triggered messages, and communication logs." },
  platform: {
    title: "Platform",
    subtitle: "Signup verification, Benefits Center affiliates, and custom domain routing.",
  },
  billing: {
    title: "Billing",
    subtitle: "NXRENT plans, owner billing, credits, and payment-provider configuration.",
    hidePageIntro: true,
  },
  ambassadors: {
    title: "Ambassadors",
    subtitle: "Applications, partner payouts (ACH & check), tax review, and program configuration.",
    hidePageIntro: true,
  },
  collections: {
    title: "Collections",
    subtitle: "Stale Square & Stripe checkouts older than 2 hours with no payment confirmation.",
  },
  "renter-signals": {
    title: "Vault & leases",
    subtitle: "Recent document uploads and lease renewal decisions across all workspaces.",
  },
  governance: {
    title: "Governance",
    subtitle: "Audit log of staff actions and platform kill switches for checkout and autopay.",
  },
  security: {
    title: "Security",
    subtitle: "Ban IPs, flag fake accounts, and review abuse controls.",
  },
  "signup-registry": {
    title: "Ops desk",
    subtitle: "Redirects to the merged ops desk registry view.",
  },
  snapshots: {
    title: "Snapshots",
    subtitle: "Workspace backups — skip unchanged, 90-day retention, keep latest + 2-day prior.",
  },
  system: {
    title: "System",
    subtitle: "Post-deploy health: environment, public app URL, and database ping.",
  },
  crons: {
    title: "Crons",
    subtitle: "Health, last run, and manual control for registered cron jobs.",
  },
  staff: { title: "Admins", subtitle: "Invite and manage marketplace admins for this console." },
};

const ADMIN_TOOLS_SECTIONS: AdminToolsSection[] = [
  "growth",
  "queues",
  "metrics",
  "finance",
  "work-orders",
  "email",
  "platform",
  "billing",
  "ambassadors",
  "collections",
  "renter-signals",
  "governance",
  "security",
  "snapshots",
  "system",
  "crons",
  "staff",
];

export function isAdminToolsSection(s: string): s is AdminToolsSection {
  return (ADMIN_TOOLS_SECTIONS as string[]).includes(s);
}

/** Sidebar / command-palette leaf. */
export type AdminNavLeaf = {
  href: string;
  label: string;
  exact?: boolean;
  /** Optional icon key used by AdminShell */
  icon?: string;
};

/** Expandable sidebar group — maps only real routes. */
type AdminNavGroup = {
  id: string;
  label: string;
  items: AdminNavLeaf[];
  /** When true, group starts expanded if any child is active */
  defaultExpandOnActive?: boolean;
};

/**
 * Primary sidebar IA (Account footer is rendered separately in AdminShell).
 * Overview uses Dashboard + Action Center — never two “Overview” links.
 */
export const ADMIN_NAV_GROUPS: AdminNavGroup[] = [
  {
    id: "overview",
    label: "Overview",
    defaultExpandOnActive: true,
    items: [
      { href: "/admin", label: "Dashboard", exact: true, icon: "dashboard" },
      { href: "/admin/tools", label: "Action Center", exact: true, icon: "action" },
    ],
  },
  {
    id: "platform",
      label: "Customers",
    defaultExpandOnActive: true,
    items: [
      { href: "/admin/clients", label: "Owners", icon: "owners" },
        { href: "/admin/clients/former-customers", label: "Former Customers", icon: "owners" },
      { href: "/admin/tools/staff", label: "Admins", exact: true, icon: "admins" },
      { href: "/admin/referrals", label: "Referrals", icon: "referrals" },
    ],
  },
  {
    id: "workspaces",
    label: "Workspaces",
    defaultExpandOnActive: true,
    items: [{ href: "/admin/workspaces/closures", label: "Closures & Feedback", icon: "owners" }],
  },
  {
    id: "operations",
    label: "Operations",
    defaultExpandOnActive: true,
    items: [
      { href: "/admin/support", label: "Support", icon: "support" },
      { href: "/admin/meetings", label: "Meetings", icon: "meetings" },
      { href: "/admin/tools/work-orders", label: "Work orders", icon: "work-orders" },
      { href: "/admin/tools/renter-signals", label: "Vault & leases", icon: "renter-signals" },
      { href: "/admin/feature-flags", label: "Flags", icon: "flags" },
      { href: "/admin/tools/queues", label: "Ops desk", icon: "queues" },
    ],
  },
  {
    id: "revenue",
    label: "Revenue",
    defaultExpandOnActive: true,
    items: [
      { href: "/admin/tools/metrics", label: "Metrics", icon: "metrics" },
      { href: "/admin/tools/finance", label: "Finance", icon: "finance" },
      { href: "/admin/tools/billing", label: "Billing", icon: "billing" },
      { href: "/admin/tools/ambassadors", label: "Ambassadors", icon: "referrals" },
      { href: "/admin/disputes", label: "Disputes", icon: "disputes" },
      { href: "/admin/tools/collections", label: "Collections", icon: "collections" },
    ],
  },
  {
    id: "communications",
    label: "Communications",
    defaultExpandOnActive: true,
    items: [{ href: "/admin/tools/email", label: "Email & SMS", icon: "email" }],
  },
  {
    id: "system",
    label: "System",
    defaultExpandOnActive: true,
    items: [
      { href: "/admin/tools/platform", label: "Platform", icon: "platform" },
      { href: "/admin/tools/growth", label: "Growth", icon: "growth" },
      { href: "/admin/tools/governance", label: "Governance", icon: "governance" },
      { href: "/admin/tools/security", label: "Security", icon: "security" },
      { href: "/admin/tools/snapshots", label: "Snapshots", icon: "snapshots" },
      { href: "/admin/tools/system", label: "System health", icon: "system" },
      { href: "/admin/tools/crons", label: "Crons", icon: "crons" },
    ],
  },
];

/** Flattened leaves for command palette / search. */
export function flattenAdminNavLeaves(): AdminNavLeaf[] {
  return ADMIN_NAV_GROUPS.flatMap((g) => g.items);
}

/** Only the most specific configured destination owns a nested URL. */
export function adminNavLeafActive(pathname: string, item: { href: string; exact?: boolean }): boolean {
  const clean = (value: string) => value.split("?")[0].replace(/\/$/, "") || "/";
  const path = clean(pathname);
  const href = clean(item.href);
  if (path === href) return true;
  if (item.exact || !path.startsWith(href + "/")) return false;
  return !flattenAdminNavLeaves().some((leaf) => {
    const child = clean(leaf.href);
    return child.startsWith(href + "/") && (path === child || !leaf.exact && path.startsWith(child + "/"));
  });
}

/**
 * Tools hub card groups — aligned with sidebar IA (staff lives under Platform, not hub cards).
 * Used by tools-hub-client; excludes redirect-only section aliases.
 */
type AdminToolGroup = {
  label: string;
  sections: AdminToolsSection[];
};

export const ADMIN_TOOL_GROUPS: AdminToolGroup[] = [
  {
    label: "Operations",
    sections: ["queues", "work-orders", "renter-signals"],
  },
  {
    label: "Revenue",
    sections: ["metrics", "finance", "billing", "ambassadors", "collections"],
  },
  {
    label: "Communications",
    sections: ["email"],
  },
  {
    label: "System",
    sections: ["platform", "growth", "governance", "security", "snapshots", "system", "crons"],
  },
];
