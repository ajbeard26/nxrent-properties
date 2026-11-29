import type { OwnerPermissionKey } from "@/lib/owner-permission-options";
import {
  STANDARD_ROLE_PERMISSIONS,
  type StandardOwnerRole,
} from "@/lib/standard-role-permission-baselines";

export type { StandardOwnerRole };

export type TeamLocationScope = "ALL" | "ASSIGNED";

export type TeamRolePreset = {
  id: string;
  label: string;
  description: string;
  standardRole: StandardOwnerRole;
  /** Extra permissions beyond the standard role baseline (Scale custom roles only). */
  extraPermissions?: OwnerPermissionKey[];
  /** When true, invites/edits default to assigned locations only. */
  locationScoped?: boolean;
};

/**
 * Product-facing team roles. Stored engine roles stay VIEWER/BILLING/OPS/ADMIN;
 * Location manager is OPS + ASSIGNED scope.
 */
export const TEAM_ROLE_PRESETS: TeamRolePreset[] = [
  {
    id: "front_desk",
    label: "Front desk",
    description: "Read renters, invoices, maintenance, messages, and reports — no edits.",
    standardRole: "VIEWER",
  },
  {
    id: "bookkeeper",
    label: "Bookkeeper",
    description: "Create invoices, collect payments, and export reports — no roster or maintenance edits.",
    standardRole: "BILLING",
  },
  {
    id: "manager",
    label: "Manager",
    description: "Manage renters, maintenance, and messages across all locations. View invoices; no payment collection.",
    standardRole: "OPS",
  },
  {
    id: "location_manager",
    label: "Location manager",
    description: "Same as Manager, limited to the locations you assign.",
    standardRole: "OPS",
    locationScoped: true,
  },
  {
    id: "admin",
    label: "Admin",
    description: "Full workspace access, including settings and team management.",
    standardRole: "ADMIN",
  },
];

export function teamPresetForId(presetId: string | null | undefined): TeamRolePreset | undefined {
  if (!presetId) return undefined;
  return TEAM_ROLE_PRESETS.find((p) => p.id === presetId);
}

/** Resolve the product role for a stored standard role + location scope. */
export function teamPresetForAssignment(
  standardRole: StandardOwnerRole | string | null | undefined,
  locationScope: TeamLocationScope | string | null | undefined = "ALL",
): TeamRolePreset | undefined {
  const role = String(standardRole || "VIEWER").toUpperCase() as StandardOwnerRole;
  const scope = String(locationScope || "ALL").toUpperCase() === "ASSIGNED" ? "ASSIGNED" : "ALL";
  if (role === "OPS" && scope === "ASSIGNED") {
    return TEAM_ROLE_PRESETS.find((p) => p.id === "location_manager");
  }
  return TEAM_ROLE_PRESETS.find((p) => p.standardRole === role && !p.locationScoped);
}

export function teamPresetIdForAssignment(
  standardRole: StandardOwnerRole | string | null | undefined,
  locationScope?: TeamLocationScope | string | null,
): string | null {
  return teamPresetForAssignment(standardRole, locationScope)?.id ?? null;
}

/** @deprecated Prefer teamPresetIdForAssignment(role, scope) so Manager vs Location manager match. */
export function teamPresetIdForStandardRole(role: StandardOwnerRole): string | null {
  return teamPresetIdForAssignment(role, "ALL");
}

export function teamRoleLabel(input: {
  roleType?: "STANDARD" | "CUSTOM" | string | null;
  standardRole: StandardOwnerRole | string | null | undefined;
  locationScope?: TeamLocationScope | string | null;
  customRoleName?: string | null;
}): string {
  if (input.roleType === "CUSTOM" && input.customRoleName?.trim()) {
    return input.customRoleName.trim();
  }
  return teamPresetForAssignment(input.standardRole, input.locationScope)?.label
    ?? String(input.standardRole || "Staff");
}

/** Full permission set for a preset — baseline standard role plus any extras (Scale custom roles). */
export function teamPresetPermissionKeys(presetId: string): OwnerPermissionKey[] {
  const preset = TEAM_ROLE_PRESETS.find((p) => p.id === presetId);
  if (!preset) return [];
  const base = STANDARD_ROLE_PERMISSIONS[preset.standardRole] ?? STANDARD_ROLE_PERMISSIONS.VIEWER;
  const extra = preset.extraPermissions ?? [];
  return [...new Set([...base, ...extra])];
}
