import {
  asOptionalTrimmedString,
  InputValidationError,
  readJsonObject,
} from "@/lib/api-input";
import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";
import { prisma } from "@/lib/prisma";
import { recordOwnerWorkspaceAudit } from "@/lib/owner-workspace-audit";
import { gatePropertiesOwnerApi, noStoreJson } from "@/lib/properties-owner-gate";
import { getPropertiesPortalBaseUrl, propertiesPortalHref } from "@/lib/site-urls";

function isHttpsUrl(value: string | null | undefined): boolean {
  if (!value) return true;
  try {
    const u = new URL(value);
    return u.protocol === "https:";
  } catch {
    return false;
  }
}

export async function GET(req: Request) {
  const gated = await gatePropertiesOwnerApi(req, "properties.settings");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;

  const [config, apiKeys] = await Promise.all([
    prisma.propertyPortalConfig.findUnique({
      where: { ownerId: ctx.ownerId },
    }),
    prisma.propertyApiKey.findMany({
      where: { ownerId: ctx.ownerId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        keyPrefix: true,
        lastUsedAt: true,
        revokedAt: true,
        createdAt: true,
      },
    }),
  ]);

  const recommendedPortalUrl = getPropertiesPortalBaseUrl();
  const recommendedSignInUrl = propertiesPortalHref("/tenant/login");

  return noStoreJson({
    settings: {
      portalDisplayName: config?.portalDisplayName ?? null,
      portalUrl: config?.portalUrl ?? null,
      tenantSignInUrl: config?.tenantSignInUrl ?? null,
      noticeSenderName: config?.noticeSenderName ?? null,
      noticeFromAddress: config?.noticeFromAddress ?? null,
      noticeFromVerification: config?.noticeFromVerification ?? "UNVERIFIED",
      noticeFromVerifiedAt: config?.noticeFromVerifiedAt?.toISOString() ?? null,
      replyToAddress: config?.replyToAddress ?? null,
      portalConnectionStatus: config?.portalConnectionStatus ?? "DISCONNECTED",
      portalConnectedAt: config?.portalConnectedAt?.toISOString() ?? null,
    },
    /** Canonical NXRENT Properties tenant host (subdomain `p`). */
    recommended: {
      portalUrl: recommendedPortalUrl,
      tenantSignInUrl: recommendedSignInUrl,
      host: "p.nxrent.com",
      label: "NXRENT Properties portal",
    },
    apiKeys: apiKeys.map((k) => ({
      id: k.id,
      name: k.name,
      keyPrefix: k.keyPrefix,
      lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
      revokedAt: k.revokedAt?.toISOString() ?? null,
      createdAt: k.createdAt.toISOString(),
    })),
  });
}

export async function PATCH(req: Request) {
  const gated = await gatePropertiesOwnerApi(req, "properties.settings");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;

  const limited = await limitAuthenticatedRequest(req, "properties-settings", ctx.actorUserId, {
    perIp: 30,
    perUser: 20,
    windowMs: 60_000,
  });
  if (limited) return limited;

  let body: Record<string, unknown>;
  try {
    body = await readJsonObject(req);
  } catch (error) {
    if (error instanceof InputValidationError) {
      return noStoreJson({ error: error.message }, { status: error.status });
    }
    return noStoreJson({ error: "Invalid request body" }, { status: 400 });
  }

  const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);
  const portalDisplayName = has("portalDisplayName")
    ? asOptionalTrimmedString(body.portalDisplayName, { max: 200 })
    : undefined;
  const portalUrl = has("portalUrl") ? asOptionalTrimmedString(body.portalUrl, { max: 2048 }) : undefined;
  const tenantSignInUrl = has("tenantSignInUrl")
    ? asOptionalTrimmedString(body.tenantSignInUrl, { max: 2048 })
    : undefined;
  const noticeSenderName = has("noticeSenderName")
    ? asOptionalTrimmedString(body.noticeSenderName, { max: 200 })
    : undefined;
  const noticeFromAddress = has("noticeFromAddress")
    ? asOptionalTrimmedString(body.noticeFromAddress, { max: 320 })
    : undefined;
  const replyToAddress = has("replyToAddress")
    ? asOptionalTrimmedString(body.replyToAddress, { max: 320 })
    : undefined;

  if ((portalUrl && !isHttpsUrl(portalUrl)) || (tenantSignInUrl && !isHttpsUrl(tenantSignInUrl))) {
    return noStoreJson({ error: "Portal URLs must use https://" }, { status: 400 });
  }

  const existing = await prisma.propertyPortalConfig.findUnique({
    where: { ownerId: ctx.ownerId },
    select: { noticeFromAddress: true, noticeFromVerification: true },
  });

  const fromChanged =
    noticeFromAddress !== undefined &&
    (noticeFromAddress || null)?.toLowerCase() !== (existing?.noticeFromAddress || null)?.toLowerCase();

  const config = await prisma.propertyPortalConfig.upsert({
    where: { ownerId: ctx.ownerId },
    create: {
      ownerId: ctx.ownerId,
      portalDisplayName: portalDisplayName || null,
      portalUrl: portalUrl || null,
      tenantSignInUrl: tenantSignInUrl || null,
      noticeSenderName: noticeSenderName || null,
      noticeFromAddress: noticeFromAddress || null,
      replyToAddress: replyToAddress || null,
      noticeFromVerification: noticeFromAddress ? "PENDING" : "UNVERIFIED",
    },
    update: {
      ...(portalDisplayName !== undefined ? { portalDisplayName: portalDisplayName || null } : {}),
      ...(portalUrl !== undefined ? { portalUrl: portalUrl || null } : {}),
      ...(tenantSignInUrl !== undefined ? { tenantSignInUrl: tenantSignInUrl || null } : {}),
      ...(noticeSenderName !== undefined ? { noticeSenderName: noticeSenderName || null } : {}),
      ...(replyToAddress !== undefined ? { replyToAddress: replyToAddress || null } : {}),
      ...(noticeFromAddress !== undefined
        ? {
            noticeFromAddress: noticeFromAddress || null,
            ...(fromChanged
              ? {
                  noticeFromVerification: noticeFromAddress ? "PENDING" : "UNVERIFIED",
                  noticeFromVerifiedAt: null,
                }
              : {}),
          }
        : {}),
    },
  });

  void recordOwnerWorkspaceAudit(prisma, {
    ownerId: ctx.ownerId,
    actorUserId: ctx.actorUserId,
    action: "properties.settings.updated",
    targetType: "propertyPortalConfig",
    targetId: config.id,
    meta: {
      portalDisplayName: config.portalDisplayName,
      portalUrl: config.portalUrl,
      fromChanged,
    },
  });

  return noStoreJson({
    settings: {
      portalDisplayName: config.portalDisplayName,
      portalUrl: config.portalUrl,
      tenantSignInUrl: config.tenantSignInUrl,
      noticeSenderName: config.noticeSenderName,
      noticeFromAddress: config.noticeFromAddress,
      noticeFromVerification: config.noticeFromVerification,
      noticeFromVerifiedAt: config.noticeFromVerifiedAt?.toISOString() ?? null,
      replyToAddress: config.replyToAddress,
      portalConnectionStatus: config.portalConnectionStatus,
      portalConnectedAt: config.portalConnectedAt?.toISOString() ?? null,
    },
  });
}
