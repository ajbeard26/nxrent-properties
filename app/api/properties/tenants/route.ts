import {
  asOptionalTrimmedString,
  asTrimmedString,
  InputValidationError,
  readJsonObject,
} from "@/lib/api-input";
import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";
import { prisma } from "@/lib/prisma";
import { recordOwnerWorkspaceAudit } from "@/lib/owner-workspace-audit";
import { createPropertyTenantInvite } from "@/lib/properties-tenant-auth";
import { gatePropertiesOwnerApi, noStoreJson } from "@/lib/properties-owner-gate";

export async function GET(req: Request) {
  const gated = await gatePropertiesOwnerApi(req, "properties.read");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;

  const [tenants, portal] = await Promise.all([
    prisma.propertyTenant.findMany({
      where: { ownerId: ctx.ownerId, archivedAt: null },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        passwordHash: true,
        createdAt: true,
        leaseParties: {
          select: {
            isPrimary: true,
            lease: { select: { id: true, status: true, unit: { select: { name: true } } } },
          },
        },
        invites: {
          where: { usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { id: true, expiresAt: true, createdAt: true },
        },
        sessions: {
          where: { revokedAt: null, expiresAt: { gt: new Date() } },
          select: { id: true },
          take: 1,
        },
      },
    }),
    prisma.propertyPortalConfig.findUnique({
      where: { ownerId: ctx.ownerId },
      select: {
        portalDisplayName: true,
        portalUrl: true,
        tenantSignInUrl: true,
        portalConnectionStatus: true,
      },
    }),
  ]);

  return noStoreJson({
    portal: {
      portalDisplayName: portal?.portalDisplayName ?? null,
      portalUrl: portal?.portalUrl ?? null,
      tenantSignInUrl: portal?.tenantSignInUrl ?? null,
      portalConnectionStatus: portal?.portalConnectionStatus ?? "DISCONNECTED",
    },
    tenants: tenants.map((t) => {
      const pendingInvite = t.invites[0] ?? null;
      const canSignIn = Boolean(t.passwordHash);
      const accessStatus = canSignIn
        ? "ready"
        : pendingInvite
          ? "invite_pending"
          : "not_invited";
      return {
        id: t.id,
        name: t.name,
        email: t.email,
        phone: t.phone,
        createdAt: t.createdAt.toISOString(),
        canSignIn,
        hasActiveSession: t.sessions.length > 0,
        accessStatus,
        pendingInvite: pendingInvite
          ? {
              id: pendingInvite.id,
              expiresAt: pendingInvite.expiresAt.toISOString(),
              createdAt: pendingInvite.createdAt.toISOString(),
            }
          : null,
        leases: t.leaseParties.map((p) => ({
          id: p.lease.id,
          status: p.lease.status,
          unitName: p.lease.unit.name,
          isPrimary: p.isPrimary,
        })),
      };
    }),
  });
}

export async function POST(req: Request) {
  const gated = await gatePropertiesOwnerApi(req, "properties.write");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;

  const limited = await limitAuthenticatedRequest(req, "properties-tenant-create", ctx.actorUserId, {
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

  try {
    const name = asTrimmedString(body.name, "name", { min: 1, max: 200 });
    const email = asTrimmedString(body.email, "email", { min: 3, max: 320 }).toLowerCase();
    const phone = asOptionalTrimmedString(body.phone, { max: 40 });
    const createInvite = body.createInvite === true;

    const tenant = await prisma.propertyTenant.create({
      data: {
        ownerId: ctx.ownerId,
        name,
        email,
        phone: phone || null,
      },
      select: { id: true, name: true, email: true, phone: true },
    });

    let invite: {
      inviteId: string;
      token: string;
      expiresAt: string;
      inviteUrl: string | null;
    } | null = null;
    if (createInvite) {
      const created = await createPropertyTenantInvite({
        ownerId: ctx.ownerId,
        tenantId: tenant.id,
        email: tenant.email,
      });
      const portal = await prisma.propertyPortalConfig.findUnique({
        where: { ownerId: ctx.ownerId },
        select: { tenantSignInUrl: true },
      });
      const { propertiesPortalHref } = await import("@/lib/site-urls");
      const signInBase = portal?.tenantSignInUrl?.trim() || propertiesPortalHref("/tenant/login");
      const inviteUrl = `${signInBase}${signInBase.includes("?") ? "&" : "?"}invite=${encodeURIComponent(created.token)}`;
      invite = {
        inviteId: created.inviteId,
        token: created.token,
        expiresAt: created.expiresAt.toISOString(),
        inviteUrl,
      };
    }

    void recordOwnerWorkspaceAudit(prisma, {
      ownerId: ctx.ownerId,
      actorUserId: ctx.actorUserId,
      action: "properties.tenant.created",
      targetType: "propertyTenant",
      targetId: tenant.id,
      meta: { email: tenant.email, inviteCreated: Boolean(invite) },
    });

    return noStoreJson(
      {
        tenant,
        invite,
        warning: invite
          ? "Copy the invite link/token now. The raw token is only shown once."
          : undefined,
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof InputValidationError) {
      return noStoreJson({ error: error.message }, { status: error.status });
    }
    if (error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "P2002") {
      return noStoreJson({ error: "A tenant with this email already exists in this workspace." }, { status: 409 });
    }
    throw error;
  }
}
