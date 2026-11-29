export const SUITE_UNIT_KINDS = ["BOOTH", "SUITE", "ROOM", "STATION", "STUDIO"] as const;

export type SuiteUnitKindCode = (typeof SUITE_UNIT_KINDS)[number];

export const SUITE_UNIT_KIND_LABELS: Record<SuiteUnitKindCode, string> = {
  BOOTH: "Booth",
  SUITE: "Suite",
  ROOM: "Room",
  STATION: "Station",
  STUDIO: "Studio",
};

export function normalizeSuiteUnitKind(raw: unknown): SuiteUnitKindCode {
  const s = String(raw ?? "")
    .trim()
    .toUpperCase();
  return SUITE_UNIT_KINDS.includes(s as SuiteUnitKindCode) ? (s as SuiteUnitKindCode) : "SUITE";
}
