import type { PrismaClient } from "@/generated/prisma/client";
import {
  resolveOwnerSalonConvenienceFee,
  type OnlineConvenienceFeeSettings,
  type OwnerSalonConvenienceFeeRow,
} from "@/lib/online-convenience-fee";

type OwnerFeeRow = OwnerSalonConvenienceFeeRow & {
  paymentMode: string;
};

/**
 * All new renter checkout is owner-direct. The owner controls any disclosed
 * convenience fee in workspace settings, regardless of a legacy stored mode.
 */
export async function resolveTenantInvoiceConvenience(
  _prisma: PrismaClient,
  owner: OwnerFeeRow,
  method: "card" | "ach",
): Promise<{ settings: OnlineConvenienceFeeSettings; achPerPaymentSurchargeCents: number }> {
  return {
    settings: resolveOwnerSalonConvenienceFee(owner, method),
    achPerPaymentSurchargeCents: 0,
  };
}
