import "server-only";

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import type { MessageThreadStateDelegate } from "@/generated/prisma/models/MessageThreadState";
import type { AdminExpenseDelegate } from "@/generated/prisma/models/AdminExpense";
import type { NxrentPlanPaymentDelegate } from "@/generated/prisma/models/NxrentPlanPayment";
import type { OwnerGrowthActivityDelegate } from "@/generated/prisma/models/OwnerGrowthActivity";
import type { OwnerGrowthLeadDelegate } from "@/generated/prisma/models/OwnerGrowthLead";
import type { AdminOwnerDisputeDelegate } from "@/generated/prisma/models/AdminOwnerDispute";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is not set");
}

const adapter = new PrismaPg({ connectionString });

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter,
    log: ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

/**
 * Typed accessor for the MessageThreadState model.
 * Workaround for Prisma v5 new-client-generator not surfacing the model as a typed
 * property on PrismaClient (the generated class uses @ts-nocheck internally).
 */
export const prismaMessageThreadState = (
  prisma as unknown as { messageThreadState: MessageThreadStateDelegate }
).messageThreadState;

/** Typed escape hatch for models not surfaced on PrismaClient by generator. */
export const prismaAdminExpense = (
  prisma as unknown as { adminExpense: AdminExpenseDelegate }
).adminExpense;

export const prismaNxrentPlanPayment = (
  prisma as unknown as { nxrentPlanPayment: NxrentPlanPaymentDelegate }
).nxrentPlanPayment;

export const prismaOwnerGrowthLead = (
  prisma as unknown as { ownerGrowthLead: OwnerGrowthLeadDelegate }
).ownerGrowthLead;

export const prismaOwnerGrowthActivity = (
  prisma as unknown as { ownerGrowthActivity: OwnerGrowthActivityDelegate }
).ownerGrowthActivity;

export const prismaAdminOwnerDispute = (
  prisma as unknown as { adminOwnerDispute: AdminOwnerDisputeDelegate }
).adminOwnerDispute;
