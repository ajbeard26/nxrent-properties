/**
 * Bootstraps the first Properties owner (role OWNER + propertiesModuleEnabled).
 * Does not import lib/prisma (server-only) — uses PrismaClient directly.
 *
 * Usage: npx prisma db seed
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";

async function main() {
  const email = (process.env.ADMIN_EMAIL || "admin@nxrent.com").trim().toLowerCase();
  const password = process.env.ADMIN_BOOTSTRAP_PASSWORD;
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    console.error("DATABASE_URL is not set");
    process.exit(1);
  }
  if (!password || password.length < 10) {
    console.error(
      [
        "ADMIN_BOOTSTRAP_PASSWORD is required (min 10 characters).",
        "Set it in .env then re-run: npx prisma db seed",
      ].join("\n"),
    );
    process.exit(1);
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl }),
  });

  try {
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
        ownerEmailVerifiedAt: new Date(),
      },
      update: {
        password: hashed,
        role: "OWNER",
        isActive: true,
        name: "Properties Admin",
        ownerEmailVerifiedAt: new Date(),
        ownerVerifyCodeHash: null,
        ownerVerifyExpiresAt: null,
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
        data: { name: "Portfolio", ownerId },
      });
    }

    await prisma.systemConfig.upsert({
      where: { key: "platform.agreements.enabled" },
      update: { value: "true" },
      create: { key: "platform.agreements.enabled", value: "true" },
    });

    console.log(`OK — Properties owner ready: ${email}`);
    console.log("Agreements feature enabled (platform.agreements.enabled=true)");
    console.log("Sign in at /p/owner/login");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
