import {
  asOptionalTrimmedString,
  asTrimmedString,
  InputValidationError,
  readJsonObject,
} from "@/lib/api-input";
import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";
import { prisma } from "@/lib/prisma";
import { recordOwnerWorkspaceAudit } from "@/lib/owner-workspace-audit";
import { getPropertyLeaseBalanceCents } from "@/lib/properties-ledger";
import {
  createPropertyTenantInvite,
  revokeAllPropertyTenantSessions,
} from "@/lib/properties-tenant-auth";
import { gatePropertiesOwnerApi, noStoreJson } from "@/lib/properties-owner-gate";
import { escapeEmailHtml, sendEmail } from "@/lib/email";

type Ctx = { params: Promise<{ tenantId: string }> };

export async function GET(req: Request, ctxParams: Ctx) {
  const gated = await gatePropertiesOwnerApi(req, "properties.read");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;
  const { tenantId } = await ctxParams.params;

  const [tenant, portal] = await Promise.all([
    prisma.propertyTenant.findFirst({
      where: { id: tenantId, ownerId: ctx.ownerId, archivedAt: null },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        passwordHash: true,
        createdAt: true,
        updatedAt: true,
        invites: {
          where: { usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { id: true, expiresAt: true, createdAt: true },
        },
        sessions: {
          where: { revokedAt: null, expiresAt: { gt: new Date() } },
          select: { id: true, lastSeenAt: true, createdAt: true, expiresAt: true },
          orderBy: { createdAt: "desc" },
          take: 5,
        },
        leaseParties: {
          orderBy: { createdAt: "desc" },
          select: {
            isPrimary: true,
            lease: {
              select: {
                id: true,
                status: true,
                startDate: true,
                endDate: true,
                agreedRentCents: true,
                dueDay: true,
                archivedAt: true,
                property: {
                  select: {
                    id: true,
                    name: true,
                    addressLine1: true,
                    city: true,
                    state: true,
                    postalCode: true,
                  },
                },
                unit: {
                  select: {
                    id: true,
                    name: true,
                    type: true,
                    squareFeet: true,
                    bedrooms: true,
                    bathrooms: true,
                    floorLabel: true,
                    whatsIncluded: true,
                    description: true,
                    askingRentCents: true,
                  },
                },
                agreements: {
                  where: { archivedAt: null, status: { not: "ARCHIVED" } },
                  orderBy: { lastActivityAt: "desc" },
                  take: 1,
                  select: { id: true, title: true, status: true, lastActivityAt: true },
                },
              },
            },
          },
        },
        tickets: {
          orderBy: { createdAt: "desc" },
          take: 8,
          select: {
            id: true,
            subject: true,
            status: true,
            priority: true,
            createdAt: true,
            property: { select: { id: true, name: true } },
            unit: { select: { id: true, name: true } },
          },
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

  if (!tenant) return noStoreJson({ error: "Tenant not found" }, { status: 404 });

  const pendingInvite = tenant.invites[0] ?? null;
  const canSignIn = Boolean(tenant.passwordHash);
  const accessStatus = canSignIn ? "ready" : pendingInvite ? "invite_pending" : "not_invited";

  const leases = [];
  for (const party of tenant.leaseParties) {
    const lease = party.lease;
    if (lease.archivedAt) continue;
    const balanceCents = await getPropertyLeaseBalanceCents({
      ownerId: ctx.ownerId,
      leaseId: lease.id,
    });
    const agreement = lease.agreements[0] ?? null;
    leases.push({
      id: lease.id,
      status: lease.status,
      startDate: lease.startDate.toISOString().slice(0, 10),
      endDate: lease.endDate?.toISOString().slice(0, 10) ?? null,
      agreedRentCents: lease.agreedRentCents,
      dueDay: lease.dueDay,
      balanceCents,
      isPrimary: party.isPrimary,
      property: lease.property,
      unit: lease.unit,
      agreement: agreement
        ? {
            id: agreement.id,
            title: agreement.title,
            status: agreement.status,
            lastActivityAt: agreement.lastActivityAt.toISOString(),
          }
        : null,
    });
  }

  return noStoreJson({
    portal: {
      portalDisplayName: portal?.portalDisplayName ?? null,
      portalUrl: portal?.portalUrl ?? null,
      tenantSignInUrl: portal?.tenantSignInUrl ?? null,
      portalConnectionStatus: portal?.portalConnectionStatus ?? "DISCONNECTED",
    },
    tenant: {
      id: tenant.id,
      name: tenant.name,
      email: tenant.email,
      phone: tenant.phone,
      createdAt: tenant.createdAt.toISOString(),
      updatedAt: tenant.updatedAt.toISOString(),
      canSignIn,
      hasActiveSession: tenant.sessions.length > 0,
      accessStatus,
      pendingInvite: pendingInvite
        ? {
            id: pendingInvite.id,
            expiresAt: pendingInvite.expiresAt.toISOString(),
            createdAt: pendingInvite.createdAt.toISOString(),
          }
        : null,
      sessions: tenant.sessions.map((s) => ({
        id: s.id,
        createdAt: s.createdAt.toISOString(),
        lastSeenAt: s.lastSeenAt?.toISOString() ?? null,
        expiresAt: s.expiresAt.toISOString(),
      })),
      leases,
      tickets: tenant.tickets.map((t) => ({
        id: t.id,
        subject: t.subject,
        status: t.status,
        priority: t.priority,
        createdAt: t.createdAt.toISOString(),
        propertyId: t.property.id,
        propertyName: t.property.name,
        unitName: t.unit?.name ?? null,
      })),
    },
  });
}

export async function PATCH(req: Request, ctxParams: Ctx) {
  const gated = await gatePropertiesOwnerApi(req, "properties.write");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;
  const { tenantId } = await ctxParams.params;

  const limited = await limitAuthenticatedRequest(req, "properties-tenant-patch", ctx.actorUserId, {
    perIp: 40,
    perUser: 30,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const tenant = await prisma.propertyTenant.findFirst({
    where: { id: tenantId, ownerId: ctx.ownerId },
    select: { id: true, email: true, name: true, archivedAt: true },
  });
  if (!tenant || tenant.archivedAt) {
    return noStoreJson({ error: "Tenant not found" }, { status: 404 });
  }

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
    const action = asTrimmedString(body.action, "action", { min: 1, max: 40 });

    if (action === "archive" || action === "remove") {
      await prisma.$transaction([
        prisma.propertyTenant.update({
          where: { id: tenant.id },
          data: { archivedAt: new Date(), passwordHash: null },
        }),
        prisma.propertyTenantInvite.updateMany({
          where: { tenantId: tenant.id, usedAt: null, revokedAt: null },
          data: { revokedAt: new Date() },
        }),
        prisma.propertyTenantSession.updateMany({
          where: { tenantId: tenant.id, revokedAt: null },
          data: { revokedAt: new Date() },
        }),
      ]);
      void recordOwnerWorkspaceAudit(prisma, {
        ownerId: ctx.ownerId,
        actorUserId: ctx.actorUserId,
        action: "properties.tenant.archived",
        targetType: "propertyTenant",
        targetId: tenant.id,
      });
      return noStoreJson({ ok: true });
    }

    if (action === "revoke_sessions") {
      const revoked = await revokeAllPropertyTenantSessions({
        ownerId: ctx.ownerId,
        tenantId: tenant.id,
      });
      void recordOwnerWorkspaceAudit(prisma, {
        ownerId: ctx.ownerId,
        actorUserId: ctx.actorUserId,
        action: "properties.tenant.sessions_revoked",
        targetType: "propertyTenant",
        targetId: tenant.id,
        meta: { revoked },
      });
      return noStoreJson({ ok: true, revoked });
    }

    if (action === "invite" || action === "resend_invite") {
      const created = await createPropertyTenantInvite({
        ownerId: ctx.ownerId,
        tenantId: tenant.id,
        email: tenant.email,
      });

      const portal = await prisma.propertyPortalConfig.findUnique({
        where: { ownerId: ctx.ownerId },
        select: {
          portalDisplayName: true,
          tenantSignInUrl: true,
          noticeSenderName: true,
          noticeFromAddress: true,
          noticeFromVerification: true,
          replyToAddress: true,
        },
      });

      const { propertiesPortalHref } = await import("@/lib/site-urls");
      const signInBase = portal?.tenantSignInUrl?.trim() || propertiesPortalHref("/tenant/login");
      const inviteUrl = `${signInBase}${signInBase.includes("?") ? "&" : "?"}invite=${encodeURIComponent(created.token)}`;

      const sendEmailFlag = body.sendEmail !== false;
      let emailed = false;
      let emailError: string | null = null;

      if (sendEmailFlag) {
        const display = portal?.portalDisplayName?.trim() || "Your landlord";
        const html = `
          <div style="font-family:system-ui,sans-serif;line-height:1.5;color:#0f172a">
            <p>Hi ${escapeEmailHtml(tenant.name.split(/\s+/)[0] || "there")},</p>
            <p>${escapeEmailHtml(display)} invited you to the tenant portal.</p>
            ${
              inviteUrl
                ? `<p><a href="${escapeEmailHtml(inviteUrl)}" style="color:#2563eb;font-weight:600">Accept invite &amp; set your password</a></p>`
                : `<p>Use this one-time invite token in the portal: <code>${escapeEmailHtml(created.token)}</code></p>`
            }
            <p style="font-size:12px;color:#64748b">This invite expires ${created.expiresAt.toLocaleDateString()}.</p>
          </div>
        `;
        const fromVerified =
          portal?.noticeFromVerification === "VERIFIED" && Boolean(portal.noticeFromAddress);
        const result = await sendEmail({
          to: tenant.email,
          subject: `${display} — tenant portal invite`,
          html,
          text: inviteUrl
            ? `Accept your tenant portal invite: ${inviteUrl}`
            : `Invite token: ${created.token}`,
          type: "property_tenant_invite",
          ownerId: ctx.ownerId,
          replyTo: portal?.replyToAddress || undefined,
          fromName: fromVerified
            ? portal?.noticeSenderName || display
            : undefined,
          fromEmail: fromVerified ? portal?.noticeFromAddress || undefined : undefined,
        });
        emailed = result.ok;
        emailError = result.ok ? null : result.error || "Email not sent";
      }

      void recordOwnerWorkspaceAudit(prisma, {
        ownerId: ctx.ownerId,
        actorUserId: ctx.actorUserId,
        action: "properties.tenant.invited",
        targetType: "propertyTenant",
        targetId: tenant.id,
        meta: { emailed, inviteId: created.inviteId },
      });

      return noStoreJson({
        invite: {
          inviteId: created.inviteId,
          token: created.token,
          expiresAt: created.expiresAt.toISOString(),
          inviteUrl,
        },
        emailed,
        emailError,
        warning: "Copy the invite link/token now. The raw token is only shown once.",
      });
    }

    if (action === "update") {
      const name = body.name != null ? asTrimmedString(body.name, "name", { min: 1, max: 200 }) : undefined;
      const phone =
        body.phone !== undefined ? asOptionalTrimmedString(body.phone, { max: 40 }) : undefined;
      const updated = await prisma.propertyTenant.update({
        where: { id: tenant.id },
        data: {
          ...(name ? { name } : {}),
          ...(phone !== undefined ? { phone: phone || null } : {}),
        },
        select: { id: true, name: true, email: true, phone: true },
      });
      return noStoreJson({ tenant: updated });
    }

    return noStoreJson({ error: "Unknown action" }, { status: 400 });
  } catch (error) {
    if (error instanceof InputValidationError) {
      return noStoreJson({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
