import "server-only";

import { prisma, prismaNxrentPlanPayment } from "@/lib/prisma";
import {
  salonHasFinancialActivity,
  type SalonFinancialActivity,
} from "@/lib/workspace-locale";

const tenantUnderOwner = (ownerId: string) => ({ location: { ownerId } });

async function loadSalonFinancialActivity(ownerId: string): Promise<SalonFinancialActivity> {
  const [invoiceCount, paymentCount, depositLedgerCount, nxrentPlanPaymentCount] = await Promise.all([
    prisma.invoice.count({ where: { tenant: tenantUnderOwner(ownerId) } }),
    prisma.payment.count({ where: { tenant: tenantUnderOwner(ownerId) } }),
    prisma.tenantSecurityDepositLedger.count({ where: { tenant: tenantUnderOwner(ownerId) } }),
    prismaNxrentPlanPayment.count({ where: { ownerId } }),
  ]);
  return { invoiceCount, paymentCount, depositLedgerCount, nxrentPlanPaymentCount };
}

export async function salonCountryCurrencyLocked(ownerId: string): Promise<boolean> {
  return salonHasFinancialActivity(await loadSalonFinancialActivity(ownerId));
}
