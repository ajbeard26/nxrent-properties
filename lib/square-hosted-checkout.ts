import type { PrismaClient } from "@/generated/prisma/client";
import { syncSquareHostedPayment } from "@/lib/square-hosted-checkout-sync";

/** Owner history cleanup uses the same provider verification as Admin Collections.
 * A missing webhook is never sufficient evidence that money was not received. */
export async function abandonStaleSquareHostedCheckouts(db: PrismaClient, invoiceId: string): Promise<number> {
  const rows = await db.payment.findMany({ where: { invoiceId, recordStatus: "PENDING", method: "CARD", squarePaymentId: null,
    OR: [{ squareOrderId: { not: null } }, { AND: [{ note: { contains: "Square checkout", mode: "insensitive" } }, { NOT: { note: { contains: "in-app", mode: "insensitive" } } }] }],
  }, select: { id: true }, take: 30 });
  let cleared = 0;
  for (const row of rows) {
    const result = await syncSquareHostedPayment(db, row.id);
    if (result.canceled) cleared++;
    else if (!result.settled) throw new Error("Square checkout is still open or processing. Cancel it in Square before clearing it here.");
  }
  return cleared;
}
