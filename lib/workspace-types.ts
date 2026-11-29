export const WORKSPACE_TYPES = [
  { value: "SALON", label: "Salon" },
  { value: "BARBERSHOP", label: "Barbershop" },
  { value: "SALON_SUITES", label: "Salon suites" },
  { value: "SPA", label: "Spa" },
  { value: "NAIL_STUDIO", label: "Nail studio" },
  { value: "WELLNESS_STUDIO", label: "Wellness studio" },
  { value: "OTHER", label: "Other workspace" },
] as const;

export type WorkspaceType = (typeof WORKSPACE_TYPES)[number]["value"];

const WORKSPACE_TYPE_VALUES = new Set<string>(WORKSPACE_TYPES.map((type) => type.value));

export function normalizeWorkspaceType(value: unknown): WorkspaceType {
  const normalized = String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");

  return WORKSPACE_TYPE_VALUES.has(normalized) ? (normalized as WorkspaceType) : "SALON";
}

export function workspaceTypeLabel(value: unknown): string {
  const normalized = normalizeWorkspaceType(value);
  return WORKSPACE_TYPES.find((type) => type.value === normalized)?.label ?? "Salon";
}
