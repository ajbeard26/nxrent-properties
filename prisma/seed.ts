/**
 * Bootstraps the first marketplace staff user (role ADMIN).
 * There is no UI to create the initial admin — only existing admins can invite staff.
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

  const existing = await prisma.user.findUnique({
    where: { email },
    include: { salonOwner: { select: { id: true } }, tenant: { select: { id: true } } },
  });

  if (existing && (existing.salonOwner || existing.tenant) && existing.role !== "ADMIN") {
    console.error(
      `${email} is already an owner or tenant account. Use a different ADMIN_EMAIL for marketplace staff.`,
    );
    process.exit(1);
  }

  const user = await prisma.user.upsert({
    where: { email },
    create: {
      email,
      password: hashed,
      name: "NXRENT Admin",
      role: "ADMIN",
      isActive: true,
    },
    update: {
      password: hashed,
      role: "ADMIN",
      isActive: true,
    },
  });

  console.log(`OK — staff admin ready: ${user.email} (sign in at /login, then /admin)`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
