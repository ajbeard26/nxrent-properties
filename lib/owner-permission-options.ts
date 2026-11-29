export type OwnerPermissionKey =
  | "tenants.read"
  | "tenants.write"
  | "invoices.read"
  | "invoices.write"
  | "invoices.collect"
  | "reporting.view"
  | "reporting.export"
  | "maintenance.read"
  | "maintenance.write"
  | "messages.read"
  | "messages.write"
  | "settings.read"
  | "settings.write"
  | "team.read"
  | "team.write"
  | "properties.read"
  | "properties.write"
  | "properties.settings";

export const OWNER_PERMISSION_OPTIONS: { key: OwnerPermissionKey; label: string; sub: string; group: string }[] = [
  { key: "tenants.read", label: "View", sub: "View renter profiles and suite assignments", group: "Renters" },
  { key: "tenants.write", label: "Manage", sub: "Create and edit renters", group: "Renters" },
  { key: "invoices.read", label: "View", sub: "View invoices and balances", group: "Collections" },
  { key: "invoices.write", label: "Manage", sub: "Create and edit invoices", group: "Collections" },
  { key: "invoices.collect", label: "Collect", sub: "Record and collect payments", group: "Collections" },
  { key: "reporting.view", label: "View", sub: "View reports and analytics", group: "Reporting" },
  { key: "reporting.export", label: "Export", sub: "Export reporting CSVs", group: "Reporting" },
  { key: "maintenance.read", label: "View", sub: "View work orders", group: "Maintenance" },
  { key: "maintenance.write", label: "Manage", sub: "Create and edit work orders", group: "Maintenance" },
  { key: "messages.read", label: "View", sub: "View renter messages", group: "Messages" },
  { key: "messages.write", label: "Send", sub: "Send renter messages", group: "Messages" },
  { key: "settings.read", label: "View", sub: "View workspace settings", group: "Settings" },
  { key: "settings.write", label: "Manage", sub: "Edit workspace settings", group: "Settings" },
  { key: "team.read", label: "View", sub: "View team members and invites", group: "Team" },
  { key: "team.write", label: "Manage", sub: "Invite teammates and manage roles", group: "Team" },
  { key: "properties.read", label: "View", sub: "View properties, units, leases, and notices", group: "Properties" },
  { key: "properties.write", label: "Manage", sub: "Create and edit properties, leases, ledger, and notices", group: "Properties" },
  { key: "properties.settings", label: "Configure", sub: "Portal URLs, notice sender, and API credentials", group: "Properties" },
];

const OWNER_PERMISSION_KEYS = OWNER_PERMISSION_OPTIONS.map((p) => p.key);

export function normalizeOwnerPermissionKeys(input: unknown): OwnerPermissionKey[] {
  if (!Array.isArray(input)) return [];
  const valid = new Set<OwnerPermissionKey>(OWNER_PERMISSION_KEYS);
  return Array.from(new Set(input.map(String).filter((key): key is OwnerPermissionKey => valid.has(key as OwnerPermissionKey))));
}
