/**
 * Backfill SalonOwner.country / currency / timeZone defaults.
 *
 * Dry-run by default. Pass --apply to write.
 *
 * - Sets missing/empty locale fields to US / USD / America/New_York when unambiguous.
 * - Prints (does not auto-change) owners whose location state/postal looks Canadian
 *   while country would remain US — for support review.
 * - Never rewrites invoice/payment/subscription amounts.
 *
 * Usage:
 *   npx tsx scripts/backfill-salon-country-currency.ts
 *   npx tsx scripts/backfill-salon-country-currency.ts --apply
 */

import "./cron-env";
import { PrismaClient } from "../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  looksLikeCanadianPostal,
  looksLikeCanadianRegion,
} from "@/lib/address-regions";
import {
  defaultCurrencyForCountry,
  defaultTimeZoneForCountry,
  normalizeWorkspaceCountry,
  normalizeWorkspaceCurrency,
} from "@/lib/workspace-locale";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is not set");
}
const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter, log: ["error"] });

function hasFlag(name: string) {
  return process.argv.includes(name);
}

async function main() {
  const apply = hasFlag("--apply");
  const owners = await prisma.salonOwner.findMany({
    select: {
      id: true,
      email: true,
      salonName: true,
      country: true,
      currency: true,
      timeZone: true,
      locations: {
        select: { state: true, zipCode: true, name: true },
        take: 5,
      },
    },
    orderBy: { createdAt: "asc" },
  });

  let wouldUpdate = 0;
  let updated = 0;
  const flagged: string[] = [];

  for (const owner of owners) {
    const country = normalizeWorkspaceCountry(owner.country) ?? "US";
    const currency =
      normalizeWorkspaceCurrency(owner.currency) ?? defaultCurrencyForCountry(country);
    const timeZone = String(owner.timeZone || "").trim() || defaultTimeZoneForCountry(country);

    const needsWrite =
      owner.country !== country ||
      owner.currency !== currency ||
      owner.timeZone !== timeZone;

    const looksCa = owner.locations.some(
      (loc) => looksLikeCanadianRegion(loc.state) || looksLikeCanadianPostal(loc.zipCode),
    );
    if (looksCa && country === "US") {
      flagged.push(
        `${owner.id} ${owner.email || ""} ${owner.salonName || ""} — location looks CA but country=${country}`,
      );
    }

    if (!needsWrite) continue;
    wouldUpdate += 1;
    console.log(
      `[${apply ? "APPLY" : "DRY"}] ${owner.id} ${owner.email || ""} → ${country}/${currency}/${timeZone}`,
    );
    if (apply) {
      await prisma.salonOwner.update({
        where: { id: owner.id },
        data: { country, currency, timeZone },
      });
      updated += 1;
    }
  }

  console.log(`\nOwners scanned: ${owners.length}`);
  console.log(`${apply ? "Updated" : "Would update"}: ${apply ? updated : wouldUpdate}`);
  if (flagged.length) {
    console.log(`\nFlagged for support review (Canadian-looking address, US country): ${flagged.length}`);
    for (const line of flagged) console.log(`  - ${line}`);
  } else {
    console.log("\nNo ambiguous Canadian-looking US workspaces flagged.");
  }
  if (!apply) {
    console.log("\nDry-run only. Re-run with --apply to write defaults.");
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
