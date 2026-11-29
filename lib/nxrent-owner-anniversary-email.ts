import { prisma } from "@/lib/prisma";

/** SystemConfig key — admin-editable body for the workspace-owner join-anniversary email. */
const NXRENT_OWNER_ANNIVERSARY_EMAIL_BODY_KEY = "nxrent_owner_anniversary_email_body";

export const DEFAULT_NXRENT_OWNER_ANNIVERSARY_EMAIL_BODY =
  "Happy join anniversary—and thank you for your first year with us. We’re grateful for your trust and look forward to supporting you and your renters in the year ahead.";

const MAX_LEN = 4000;

export async function getNxrentOwnerAnniversaryEmailBodyResolved(): Promise<string> {
  const row = await prisma.systemConfig.findUnique({
    where: { key: NXRENT_OWNER_ANNIVERSARY_EMAIL_BODY_KEY },
    select: { value: true },
  });
  const t = row?.value?.trim();
  return t || DEFAULT_NXRENT_OWNER_ANNIVERSARY_EMAIL_BODY;
}

export async function setNxrentOwnerAnniversaryEmailBody(raw: string): Promise<string> {
  const t = raw.trim().slice(0, MAX_LEN);
  await prisma.systemConfig.upsert({
    where: { key: NXRENT_OWNER_ANNIVERSARY_EMAIL_BODY_KEY },
    create: { key: NXRENT_OWNER_ANNIVERSARY_EMAIL_BODY_KEY, value: t },
    update: { value: t },
  });
  return t || DEFAULT_NXRENT_OWNER_ANNIVERSARY_EMAIL_BODY;
}
