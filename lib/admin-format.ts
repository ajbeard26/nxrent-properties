/** Shared formatting helpers for admin workspace pages. */

import { formatSalonMoney, type WorkspaceCurrency } from "@/lib/workspace-locale";

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleDateString();
  } catch {
    return "—";
  }
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return "—";
  }
}

/** Marketplace / NXRENT plan amounts default to USD. Pass currency for salon renter money. */
export function formatMoney(n: number, currency: WorkspaceCurrency | string = "USD"): string {
  const cur = String(currency || "USD").toUpperCase() === "CAD" ? "CAD" : "USD";
  return formatSalonMoney(n, cur, { compact: n % 1 === 0 });
}

export function formatMoneyWhole(n: number, currency: WorkspaceCurrency | string = "USD"): string {
  const cur = String(currency || "USD").toUpperCase() === "CAD" ? "CAD" : "USD";
  return formatSalonMoney(Number.isFinite(n) ? n : 0, cur, { compact: true });
}

/** Always two decimal places — use for invoice/payment amounts. */
export function formatMoneyFixed(n: number, currency: WorkspaceCurrency | string = "USD"): string {
  const cur = String(currency || "USD").toUpperCase() === "CAD" ? "CAD" : "USD";
  return formatSalonMoney(Number.isFinite(n) ? n : 0, cur);
}

/** Short locale date: "Jan 15, 2024". Null-safe. */
export function formatDateShort(value: string | null | undefined): string {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return "—";
  }
}

export function formatRelative(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

/** Owner plan enum → short admin label. */
export function formatOwnerPlanLabel(plan: string | null | undefined): string {
  const p = String(plan || "").trim().toUpperCase();
  if (p === "SOLO") return "Starter";
  if (p === "GROWTH") return "Growth";
  if (p === "SCALE") return "Scale";
  return p || "—";
}

export function formatNextBillDate(iso: string): string {
  try {
    const d = new Date(iso);
    return new Intl.DateTimeFormat(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(d);
  } catch {
    return "—";
  }
}

export function initials(value: string): string {
  const bits = value
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase());
  return bits.join("") || "?";
}
