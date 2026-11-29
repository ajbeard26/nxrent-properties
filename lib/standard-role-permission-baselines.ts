import type { OwnerPermissionKey } from "@/lib/owner-permission-options";

export type StandardOwnerRole = "VIEWER" | "BILLING" | "OPS" | "ADMIN";

export const STANDARD_ROLE_PERMISSIONS: Record<StandardOwnerRole, OwnerPermissionKey[]> = {
  VIEWER: ["tenants.read", "invoices.read", "maintenance.read", "messages.read", "reporting.view", "properties.read"],
  BILLING: [
    "tenants.read",
    "invoices.read",
    "invoices.write",
    "invoices.collect",
    "reporting.view",
    "reporting.export",
    "properties.read",
  ],
  OPS: [
    "tenants.read",
    "tenants.write",
    "maintenance.read",
    "maintenance.write",
    "messages.read",
    "messages.write",
    "invoices.read",
    "reporting.view",
    "properties.read",
    "properties.write",
  ],
  ADMIN: [
    "tenants.read",
    "tenants.write",
    "invoices.read",
    "invoices.write",
    "invoices.collect",
    "reporting.view",
    "reporting.export",
    "maintenance.read",
    "maintenance.write",
    "messages.read",
    "messages.write",
    "settings.read",
    "settings.write",
    "team.read",
    "team.write",
    "properties.read",
    "properties.write",
    "properties.settings",
  ],
};

/**
 * Baseline labels for engine roles. Product UI should prefer TEAM_ROLE_PRESETS
 * (Front desk / Bookkeeper / Manager / Location manager / Admin) via teamRoleLabel.
 */
export const STANDARD_ROLE_META: Record<StandardOwnerRole, { label: string; summary: string }> = {
  VIEWER: {
    label: "Front desk",
    summary: "Read renters, invoices, maintenance, messages, and reports — no edits",
  },
  BILLING: {
    label: "Bookkeeper",
    summary: "Create invoices, collect payments, and export reports — no roster or maintenance edits",
  },
  OPS: {
    label: "Manager",
    summary: "Manage renters, maintenance, and messages — view invoices, no payment collection",
  },
  ADMIN: {
    label: "Admin",
    summary: "Full access including settings and team management",
  },
};

export const STANDARD_ROLE_ORDER: StandardOwnerRole[] = ["VIEWER", "BILLING", "OPS", "ADMIN"];

export function standardRoleLabel(role: StandardOwnerRole): string {
  return STANDARD_ROLE_META[role]?.label ?? role;
}
