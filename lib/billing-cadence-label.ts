import type { BillingCadence } from "@/generated/prisma/client";

/** Short phrase for contracts and summaries, e.g. "month", "week". */
export function billingCadencePlain(cadence: BillingCadence, custom: string | null | undefined): string {
  switch (cadence) {
    case "DAILY":
      return "day";
    case "WEEKLY":
      return "week";
    case "MONTHLY":
      return "month";
    case "AUTO":
      return "month (auto)";
    case "CUSTOM":
      return custom?.trim() || "custom billing period";
    default:
      return "month";
  }
}
