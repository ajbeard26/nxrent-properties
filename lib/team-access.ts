/** Workspace team directory: owner staff vs renter portal accounts. */

export type TeamAccessKind = "OWNER" | "STAFF" | "RENTER" | "STAFF_RENTER";

export const TEAM_ACCESS_LABELS: Record<TeamAccessKind, string> = {
  OWNER: "Workspace owner",
  STAFF: "Staff",
  RENTER: "Renter portal",
  STAFF_RENTER: "Staff + Renter",
};

export function teamAccessBadgeClass(kind: TeamAccessKind): string {
  if (kind === "OWNER") return "bg-slate-900 text-white";
  if (kind === "STAFF") return "bg-indigo-100 text-indigo-800";
  if (kind === "STAFF_RENTER") return "bg-violet-100 text-violet-900";
  return "bg-emerald-100 text-emerald-800";
}
