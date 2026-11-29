import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import { recordOwnerWorkspaceAudit } from "@/lib/owner-workspace-audit";
import { gatePropertiesOwnerApi, noStoreJson } from "@/lib/properties-owner-gate";

/** Send a test notice email and mark From as verified when SMTP accepts it (dev/sandbox safe). */
export async function POST(req: Request) {
  const gated = await gatePropertiesOwnerApi(req, "properties.settings");
  if ("error" in gated) return gated.error;
  const { ctx, user } = gated;

  const limited = await limitAuthenticatedRequest(req, "properties-test-email", ctx.actorUserId, {
    perIp: 10,
    perUser: 5,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const config = await prisma.propertyPortalConfig.findUnique({
    where: { ownerId: ctx.ownerId },
  });
  if (!config?.noticeFromAddress) {
    return noStoreJson({ error: "Save a notice From address before sending a test email." }, { status: 400 });
  }

  const to = user.email?.trim();
  if (!to) {
    return noStoreJson({ error: "Your account email is required to receive the test message." }, { status: 400 });
  }
  const isDev = process.env.NODE_ENV !== "production";
  const result = await sendEmail({
    to,
    subject: `[${config.portalDisplayName || "Properties"}] Test notice email`,
    html: `<p>This is a test Properties notice email from NXRENT.</p><p>From: ${config.noticeFromAddress}</p>${isDev ? "<p><em>Development / sandbox mode.</em></p>" : ""}`,
    text: `Test Properties notice email from ${config.noticeFromAddress}`,
    type: "property_notice_test",
    ownerId: ctx.ownerId,
    replyTo: config.replyToAddress || undefined,
    fromName: config.noticeSenderName || config.portalDisplayName || "Properties",
    fromEmail: config.noticeFromAddress,
    requireSmtp: !isDev,
  });

  if (!result.ok && !isDev) {
    await prisma.propertyPortalConfig.update({
      where: { ownerId: ctx.ownerId },
      data: { noticeFromVerification: "PENDING" },
    });
    return noStoreJson({ error: result.error || "Test email failed" }, { status: 502 });
  }

  const updated = await prisma.propertyPortalConfig.update({
    where: { ownerId: ctx.ownerId },
    data: {
      noticeFromVerification: "VERIFIED",
      noticeFromVerifiedAt: new Date(),
    },
    select: {
      noticeFromVerification: true,
      noticeFromVerifiedAt: true,
      noticeFromAddress: true,
    },
  });

  void recordOwnerWorkspaceAudit(prisma, {
    ownerId: ctx.ownerId,
    actorUserId: ctx.actorUserId,
    action: "properties.settings.test_email",
    targetType: "propertyPortalConfig",
    targetId: config.id,
    meta: { to, verified: true, sandbox: isDev },
  });

  return noStoreJson({
    ok: true,
    deliveredTo: to,
    sandbox: isDev,
    noticeFromVerification: updated.noticeFromVerification,
    noticeFromVerifiedAt: updated.noticeFromVerifiedAt?.toISOString() ?? null,
  });
}
