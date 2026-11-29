/**
 * Local/dev sample data for Properties.
 * Usage: npx tsx scripts/seed-properties-sample.ts --ownerId=<SalonOwner.id>
 * Refuses to run when NODE_ENV=production.
 */
import { PrismaClient } from "../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to seed Properties sample data in production.");
  process.exit(1);
}

const ownerIdArg = process.argv.find((a) => a.startsWith("--ownerId="))?.slice("--ownerId=".length);
if (!ownerIdArg) {
  console.error("Usage: npx tsx scripts/seed-properties-sample.ts --ownerId=<SalonOwner.id>");
  process.exit(1);
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

async function main() {
  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerIdArg },
    select: { id: true, propertiesModuleEnabled: true, salonName: true, email: true },
  });
  if (!owner) {
    throw new Error(`SalonOwner ${ownerIdArg} not found`);
  }

  const property = await prisma.managedProperty.create({
    data: {
      ownerId: owner.id,
      name: "3057 Main Street",
      addressLine1: "3057 Main Street",
      city: "Marlette",
      state: "MI",
      postalCode: "48453",
      country: "US",
      type: "MIXED_USE",
      units: {
        create: [
          {
            ownerId: owner.id,
            name: "Upstairs apartment",
            type: "RESIDENTIAL",
            occupancyStatus: "VACANT",
            askingRentCents: 150_000,
          },
          {
            ownerId: owner.id,
            name: "Ground-floor commercial",
            type: "COMMERCIAL",
            occupancyStatus: "VACANT",
            askingRentCents: 150_000,
          },
        ],
      },
    },
    select: {
      id: true,
      name: true,
      units: { select: { id: true, name: true, askingRentCents: true } },
    },
  });

  console.log(
    JSON.stringify(
      {
        ok: true,
        ownerId: owner.id,
        propertiesModuleEnabled: owner.propertiesModuleEnabled,
        property,
        note: "Enable Properties from platform admin before using the workspace UI.",
      },
      null,
      2,
    ),
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
