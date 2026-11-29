/**
 * Deletes all Properties module data from the *main* NXRENT database
 * (booth-rent app). Point DATABASE_URL at the main DB before running.
 *
 * Usage (from p.nxrent, after loading main app URL):
 *   $env:DATABASE_URL="postgresql://…/nxrent_next_db?schema=public"
 *   npx tsx scripts/purge-properties-from-main-db.ts --apply
 */
import { PrismaClient } from "@/generated/prisma/client";

const APPLY = process.argv.includes("--apply");

async function main() {
  const url = process.env.DATABASE_URL || "";
  if (url.includes("p_nxrent_com_next_db")) {
    console.error("Refusing to purge: DATABASE_URL points at the Properties DB.");
    process.exit(1);
  }
  if (!url.includes("nxrent_next_db") && !APPLY) {
    console.warn("Warning: DATABASE_URL does not look like the main nxrent_next_db.");
  }

  const prisma = new PrismaClient();
  try {
    const counts = {
      tickets: await prisma.propertyTicket.count(),
      properties: await prisma.managedProperty.count(),
      units: await prisma.propertyUnit.count(),
      leases: await prisma.propertyLease.count(),
      tenants: await prisma.propertyTenant.count(),
      fees: await prisma.propertyApplicationFee.count(),
      notices: await prisma.propertyNotice.count(),
      apiKeys: await prisma.propertyApiKey.count(),
      portals: await prisma.propertyPortalConfig.count(),
      enabledOwners: await prisma.salonOwner.count({ where: { propertiesModuleEnabled: true } }),
    };
    console.log("Properties rows on this DATABASE_URL:", counts);

    if (!APPLY) {
      console.log("Dry-run only. Re-run with --apply to delete.");
      return;
    }

    // Restrict FKs require child-first deletes.
    await prisma.$transaction(async (tx) => {
      await tx.propertyTicketAttachment.deleteMany({});
      await tx.propertyTicketReply.deleteMany({});
      await tx.propertyTicket.deleteMany({});
      await tx.propertyNoticeEmail.deleteMany({});
      await tx.propertyNoticeRecipient.deleteMany({});
      await tx.propertyNotice.deleteMany({});
      await tx.propertyLedgerEntry.deleteMany({});
      await tx.propertyLeaseTenant.deleteMany({});
      await tx.propertyApplicationFee.deleteMany({});
      await tx.propertyLease.deleteMany({});
      await tx.propertyUnit.deleteMany({});
      await tx.managedProperty.deleteMany({});
      await tx.propertyTenantSession.deleteMany({});
      await tx.propertyTenantInvite.deleteMany({});
      await tx.propertyTenant.deleteMany({});
      await tx.propertyApiKey.deleteMany({});
      await tx.propertyPortalConfig.deleteMany({});
      await tx.salonOwner.updateMany({
        where: { propertiesModuleEnabled: true },
        data: {
          propertiesModuleEnabled: false,
          propertiesModuleDisabledAt: new Date(),
        },
      });
    });

    console.log("OK — purged Properties data and disabled propertiesModuleEnabled on this DB.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
