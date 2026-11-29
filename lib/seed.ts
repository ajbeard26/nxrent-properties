import { prisma } from "@/lib/prisma";

async function main() {
  await prisma.invoice.deleteMany();
  await prisma.tenant.deleteMany();
  await prisma.suite.deleteMany();
  await prisma.location.deleteMany();
  await prisma.salonOwner.deleteMany();

  const owner = await prisma.salonOwner.create({
    data: {
      email: "owner@nxrent.com",
      name: "NXrent Demo Owner",
      locations: {
        create: [
          {
            name: "Downtown Salon",
            suites: {
              create: [
                { name: "Suite 1" },
                { name: "Suite 2" },
                { name: "Suite 3" },
                { name: "Suite 4" },
              ],
            },
          },
        ],
      },
    },
    include: {
      locations: {
        include: {
          suites: true,
        },
      },
    },
  });

  const suites = owner.locations[0].suites;

  const tenant1 = await prisma.tenant.create({
    data: {
      name: "Jasmine Lee",
      email: "jasmine@example.com",
      locationId: owner.locations[0].id,
      suiteId: suites[0].id,
    },
  });

  const tenant2 = await prisma.tenant.create({
    data: {
      name: "Monica Hart",
      email: "monica@example.com",
      locationId: owner.locations[0].id,
      suiteId: suites[1].id,
    },
  });

  const tenant3 = await prisma.tenant.create({
    data: {
      name: "Tina Brooks",
      email: "tina@example.com",
      locationId: owner.locations[0].id,
      suiteId: suites[2].id,
    },
  });

  await prisma.invoice.createMany({
    data: [
      { tenantId: tenant1.id, amount: 425, status: "PENDING" },
      { tenantId: tenant2.id, amount: 550, status: "PENDING" },
      { tenantId: tenant3.id, amount: 310, status: "PAID" },
    ],
  });
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
