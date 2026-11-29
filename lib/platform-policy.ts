import { prisma } from "@/lib/prisma";

const OWNER_VERIFY_KEY = "owner_signup_email_verification_enabled";

export async function isOwnerSignupVerificationEnabled(): Promise<boolean> {
  try {
    const row = await prisma.systemConfig.findUnique({ where: { key: OWNER_VERIFY_KEY } });
    // Default ON — email/password owner signups must verify. Explicit "false" turns it off.
    if (!row) return true;
    return row.value !== "false";
  } catch {
    return true;
  }
}

export async function setOwnerSignupVerificationEnabled(enabled: boolean): Promise<void> {
  await prisma.systemConfig.upsert({
    where: { key: OWNER_VERIFY_KEY },
    create: { key: OWNER_VERIFY_KEY, value: enabled ? "true" : "false" },
    update: { value: enabled ? "true" : "false" },
  });
}
