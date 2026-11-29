import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";
import { prisma } from "@/lib/prisma";
import { recordOwnerWorkspaceAudit } from "@/lib/owner-workspace-audit";
import { gatePropertiesOwnerApi, noStoreJson } from "@/lib/properties-owner-gate";

/** Marks portal connection status based on configured URLs + active API key. */
export async function POST(req: Request) {
  const gated = await gatePropertiesOwnerApi(req, "properties.settings");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;

  const limited = await limitAuthenticatedRequest(req, "properties-connection-check", ctx.actorUserId, {
    perIp: 20,
    perUser: 10,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const [config, activeKeyCount] = await Promise.all([
    prisma.propertyPortalConfig.findUnique({ where: { ownerId: ctx.ownerId } }),
    prisma.propertyApiKey.count({ where: { ownerId: ctx.ownerId, revokedAt: null } }),
  ]);

  const hasUrls = Boolean(config?.portalUrl && config?.tenantSignInUrl);
  const status = hasUrls && activeKeyCount > 0 ? "CONNECTED" : hasUrls || activeKeyCount > 0 ? "PENDING" : "DISCONNECTED";

  const updated = await prisma.propertyPortalConfig.upsert({
    where: { ownerId: ctx.ownerId },
    create: {
      ownerId: ctx.ownerId,
      portalConnectionStatus: status,
      portalConnectedAt: status === "CONNECTED" ? new Date() : null,
    },
    update: {
      portalConnectionStatus: status,
      portalConnectedAt: status === "CONNECTED" ? new Date() : config?.portalConnectedAt ?? null,
    },
    select: {
      portalConnectionStatus: true,
      portalConnectedAt: true,
      portalUrl: true,
      tenantSignInUrl: true,
    },
  });

  void recordOwnerWorkspaceAudit(prisma, {
    ownerId: ctx.ownerId,
    actorUserId: ctx.actorUserId,
    action: "properties.settings.connection_check",
    targetType: "propertyPortalConfig",
    meta: { status, activeKeyCount },
  });

  return noStoreJson({
    portalConnectionStatus: updated.portalConnectionStatus,
    portalConnectedAt: updated.portalConnectedAt?.toISOString() ?? null,
    checks: {
      portalUrl: Boolean(updated.portalUrl),
      tenantSignInUrl: Boolean(updated.tenantSignInUrl),
      activeApiKey: activeKeyCount > 0,
    },
  });
}
