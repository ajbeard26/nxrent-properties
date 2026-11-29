import { escapeCsvCell } from "@/lib/csv";

export function csvRow(cells: (string | number | null | undefined)[]): string {
  return cells.map((c) => escapeCsvCell(c == null ? "" : c)).join(",");
}
