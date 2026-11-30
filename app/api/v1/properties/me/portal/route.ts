import { prisma } from "@/lib/prisma";
import {
  privateNoStoreJson,
  rateLimitPropertyTenantApi,
  requirePropertyTenantAuth,
} from "@/lib/properties-tenant-api";

/** Tenant-safe portal contact / branding for external hosts (e.g. AMLMH). */
export async function GET(req: Request) {
  const limited = await rateLimitPropertyTenantApi(req, "me-portal", { perIp: 60, windowMs: 60_000 });
  if (limited) return limited;

  const auth = await requirePropertyTenantAuth(req);
  if ("error" in auth) return auth.error;

  const owner = await prisma.salonOwner.findFirst({
    where: { id: auth.ownerId },
    select: {
      salonName: true,
      name: true,
      propertyPortalConfig: {
        select: {
          portalDisplayName: true,
          noticeSenderName: true,
          noticeFromAddress: true,
          replyToAddress: true,
        },
      },
    },
  });

  const config = owner?.propertyPortalConfig;
  const displayName =
    config?.portalDisplayName?.trim() ||
    owner?.salonName?.trim() ||
    owner?.name?.trim() ||
    null;
  const mail =
    config?.replyToAddress?.trim() ||
    config?.noticeFromAddress?.trim() ||
    null;

  return privateNoStoreJson({
    portal: {
      displayName,
      senderName: config?.noticeSenderName?.trim() || displayName,
      mail,
      fromAddress: config?.noticeFromAddress?.trim() || null,
      replyToAddress: config?.replyToAddress?.trim() || null,
    },
  });
}
