/**
 * Creates/resets the Properties owner login on whatever DATABASE_URL is in .env.
 *
 * On VPS:
 *   cd /var/www/p-nxrent-com
 *   npx tsx scripts/bootstrap-properties-owner.ts
 */
import { config } from "dotenv";
import { resolve } from "path";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

config({ path: resolve(process.cwd(), ".env") });

async function main() {
  const databaseUrl = process.env.DATABASE_URL || "";
  const email = (process.env.ADMIN_EMAIL || "admin@nxrent.com").trim().toLowerCase();
  const password = process.env.ADMIN_BOOTSTRAP_PASSWORD?.trim();

  console.log("DATABASE_URL:", databaseUrl.replace(/:[^:@/]+@/, ":***@").slice(0, 140));
  if (!databaseUrl.includes("p_nxrent_com_next_db")) {
    console.warn("Warning: DATABASE_URL does not look like p_nxrent_com_next_db");
  }
  if (!password || password.length < 10) {
    console.error("Set ADMIN_BOOTSTRAP_PASSWORD in .env (min 10 characters).");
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
      await prisma.location.create({ data: { name: "Portfolio", ownerId } });
    }

    const stored = await prisma.user.findUnique({ where: { email }, select: { password: true } });
    const check = stored?.password ? await bcrypt.compare(password, stored.password) : false;
    console.log(`OK — ${email} ready (password verify: ${check ? "pass" : "FAIL"})`);
    console.log("Sign in: https://p.nxrent.com/p/owner/login");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
