/**
 * Bootstraps the first Properties owner (role OWNER + propertiesModuleEnabled).
 * Platform ADMIN cannot sign in on p.nxrent.com — this creates a usable Properties account.
 *
 * Usage (PowerShell):
 *   $env:ADMIN_BOOTSTRAP_PASSWORD='YourPasswordAtLeast10Chars'; npx prisma db seed
 *
 * Optional: $env:ADMIN_EMAIL='you@company.com' (default: admin@nxrent.com)
 */
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";

async function main() {
  const email = (process.env.ADMIN_EMAIL || "admin@nxrent.com").trim().toLowerCase();
  const password = process.env.ADMIN_BOOTSTRAP_PASSWORD;

  if (!password || password.length < 10) {
    console.error(
      [
        "ADMIN_BOOTSTRAP_PASSWORD is required (min 10 characters).",
        "Example:",
        '  $env:ADMIN_BOOTSTRAP_PASSWORD="YourSecurePass123"; npx prisma db seed',
      ].join("\n"),
    );
    process.exit(1);
  }

  const hashed = await bcrypt.hash(password, 10);
  const salonName = "NXRENT Properties";

  const user = await prisma.user.upsert({
    where: { email },
    create: {
      email,
      password: hashed,
      name: "Properties Admin",
      role: "OWNER",
      isActive: true,
    },
    update: {
      password: hashed,
      role: "OWNER",
      isActive: true,
      name: "Properties Admin",
    },
  });

  const existingOwner = await prisma.salonOwner.findFirst({
    where: { OR: [{ userId: user.id }, { email }] },
    select: { id: true },
  });

  let ownerId: string;
  if (existingOwner) {
    const owner = await prisma.salonOwner.update({
      where: { id: existingOwner.id },
      data: {
        userId: user.id,
        email,
        name: "Properties Admin",
        salonName,
        propertiesModuleEnabled: true,
        propertiesModuleEnabledAt: new Date(),
        propertiesModuleDisabledAt: null,
        onboardingCompleted: true,
        workspaceStanding: "ACTIVE",
        selectedPlan: "GROWTH",
      },
      select: { id: true },
    });
    ownerId = owner.id;
  } else {
    const owner = await prisma.salonOwner.create({
      data: {
        userId: user.id,
        email,
        name: "Properties Admin",
        salonName,
        propertiesModuleEnabled: true,
        propertiesModuleEnabledAt: new Date(),
        onboardingCompleted: true,
        workspaceStanding: "ACTIVE",
        selectedPlan: "GROWTH",
        inviteCode: `NX${crypto.randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`,
      },
      select: { id: true },
    });
    ownerId = owner.id;
  }

  const locationCount = await prisma.location.count({ where: { ownerId } });
  if (locationCount === 0) {
    await prisma.location.create({
      data: {
        name: "Portfolio",
        ownerId,
      },
    });
  }

  console.log(`OK — Properties owner ready: ${email}`);
  console.log(`Sign in at /p/owner/login (Properties module enabled).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
