import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { comparePassword, hashPassword } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { timingSafeEqualString } from "@/lib/timing-safe-string";

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function hashPropertyToken(raw: string): string {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

function newOpaqueToken(): string {
  return randomBytes(32).toString("base64url");
}

export async function createPropertyTenantInvite(opts: {
  ownerId: string;
  tenantId: string;
  email: string;
}): Promise<{ inviteId: string; token: string; expiresAt: Date }> {
  // Revoke outstanding invites for this tenant.
  await prisma.propertyTenantInvite.updateMany({
    where: { ownerId: opts.ownerId, tenantId: opts.tenantId, usedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });

  const token = newOpaqueToken();
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
  const invite = await prisma.propertyTenantInvite.create({
    data: {
      ownerId: opts.ownerId,
      tenantId: opts.tenantId,
      email: opts.email.trim().toLowerCase(),
      tokenHash: hashPropertyToken(token),
      expiresAt,
    },
    select: { id: true, expiresAt: true },
  });
  return { inviteId: invite.id, token, expiresAt: invite.expiresAt };
}

export async function revokePropertyTenantInvite(opts: {
  ownerId: string;
  inviteId: string;
}): Promise<boolean> {
  const result = await prisma.propertyTenantInvite.updateMany({
    where: { id: opts.inviteId, ownerId: opts.ownerId, usedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count === 1;
}

export async function acceptPropertyTenantInvite(opts: {
  ownerId: string;
  token: string;
  password: string;
}): Promise<{ tenantId: string; sessionToken: string; expiresAt: Date } | { error: string; status: number }> {
  const tokenHash = hashPropertyToken(opts.token);
  const invite = await prisma.propertyTenantInvite.findFirst({
    where: { ownerId: opts.ownerId, tokenHash },
    select: {
      id: true,
      tenantId: true,
      email: true,
      expiresAt: true,
      usedAt: true,
      revokedAt: true,
      tenant: { select: { id: true, archivedAt: true } },
    },
  });
  if (!invite || invite.revokedAt || invite.usedAt) {
    return { error: "Invitation is invalid or no longer available.", status: 400 };
  }
  if (invite.expiresAt.getTime() < Date.now()) {
    return { error: "Invitation has expired.", status: 400 };
  }
  if (invite.tenant.archivedAt) {
    return { error: "Tenant account is archived.", status: 403 };
  }

  const passwordHash = await hashPassword(opts.password);
  await prisma.$transaction([
    prisma.propertyTenant.update({
      where: { id: invite.tenantId },
      data: { passwordHash },
    }),
    prisma.propertyTenantInvite.update({
      where: { id: invite.id },
      data: { usedAt: new Date() },
    }),
  ]);

  const session = await createPropertyTenantSession({
    ownerId: opts.ownerId,
    tenantId: invite.tenantId,
  });
  return { tenantId: invite.tenantId, ...session };
}

export async function loginPropertyTenant(opts: {
  ownerId: string;
  email: string;
  password: string;
}): Promise<{ tenantId: string; sessionToken: string; expiresAt: Date } | { error: string; status: number }> {
  const email = opts.email.trim().toLowerCase();
  const tenant = await prisma.propertyTenant.findFirst({
    where: { ownerId: opts.ownerId, email, archivedAt: null },
    select: { id: true, passwordHash: true },
  });
  if (!tenant?.passwordHash) {
    return { error: "Invalid email or password.", status: 401 };
  }
  const ok = await comparePassword(opts.password, tenant.passwordHash);
  if (!ok) {
    return { error: "Invalid email or password.", status: 401 };
  }
  const session = await createPropertyTenantSession({
    ownerId: opts.ownerId,
    tenantId: tenant.id,
  });
  return { tenantId: tenant.id, ...session };
}

export async function createPropertyTenantSession(opts: {
  ownerId: string;
  tenantId: string;
}): Promise<{ sessionToken: string; expiresAt: Date }> {
  const sessionToken = newOpaqueToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await prisma.propertyTenantSession.create({
    data: {
      ownerId: opts.ownerId,
      tenantId: opts.tenantId,
      tokenHash: hashPropertyToken(sessionToken),
      expiresAt,
    },
  });
  return { sessionToken, expiresAt };
}

export async function revokePropertyTenantSession(opts: {
  ownerId: string;
  sessionToken: string;
}): Promise<boolean> {
  const result = await prisma.propertyTenantSession.updateMany({
    where: {
      ownerId: opts.ownerId,
      tokenHash: hashPropertyToken(opts.sessionToken),
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });
  return result.count === 1;
}

export async function revokeAllPropertyTenantSessions(opts: {
  ownerId: string;
  tenantId: string;
}): Promise<number> {
  const result = await prisma.propertyTenantSession.updateMany({
    where: { ownerId: opts.ownerId, tenantId: opts.tenantId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count;
}

export type PropertyTenantSessionAuth = {
  ownerId: string;
  tenantId: string;
  sessionId: string;
};

export async function authenticatePropertyTenantSession(opts: {
  ownerId?: string | null;
  sessionToken: string | null | undefined;
}): Promise<PropertyTenantSessionAuth | null> {
  const raw = opts.sessionToken?.trim();
  if (!raw) return null;
  const tokenHash = hashPropertyToken(raw);
  const session = await prisma.propertyTenantSession.findFirst({
    where: {
      ...(opts.ownerId ? { ownerId: opts.ownerId } : {}),
      tokenHash,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      tenant: { archivedAt: null },
    },
    select: { id: true, ownerId: true, tenantId: true },
  });
  if (!session) return null;
  // Defense in depth: hash compare already via lookup; keep timing-safe path for future dual-read.
  if (!timingSafeEqualString(tokenHash, tokenHash)) return null;
  void prisma.propertyTenantSession
    .update({ where: { id: session.id }, data: { lastSeenAt: new Date() } })
    .catch(() => {});
  return { ownerId: session.ownerId, tenantId: session.tenantId, sessionId: session.id };
}

/** Accept invite using the unique invite token (first-party p.nxrent.com portal). */
export async function acceptPropertyTenantInviteByToken(opts: {
  token: string;
  password: string;
}): Promise<
  | { ownerId: string; tenantId: string; sessionToken: string; expiresAt: Date }
  | { error: string; status: number }
> {
  const tokenHash = hashPropertyToken(opts.token);
  const invite = await prisma.propertyTenantInvite.findFirst({
    where: { tokenHash },
    select: {
      id: true,
      ownerId: true,
      tenantId: true,
      expiresAt: true,
      usedAt: true,
      revokedAt: true,
      tenant: { select: { id: true, archivedAt: true } },
      owner: { select: { propertiesModuleEnabled: true } },
    },
  });
  if (!invite || invite.revokedAt || invite.usedAt) {
    return { error: "Invitation is invalid or no longer available.", status: 400 };
  }
  if (!invite.owner.propertiesModuleEnabled) {
    return { error: "This portal is not available.", status: 403 };
  }
  if (invite.expiresAt.getTime() < Date.now()) {
    return { error: "Invitation has expired.", status: 400 };
  }
  if (invite.tenant.archivedAt) {
    return { error: "Tenant account is archived.", status: 403 };
  }

  const accepted = await acceptPropertyTenantInvite({
    ownerId: invite.ownerId,
    token: opts.token,
    password: opts.password,
  });
  if ("error" in accepted) return accepted;
  return { ownerId: invite.ownerId, ...accepted };
}

/** Email login for the first-party portal (resolves workspace from invite history / unique email). */
export async function loginPropertyTenantByEmail(opts: {
  email: string;
  password: string;
  ownerId?: string | null;
}): Promise<
  | { ownerId: string; tenantId: string; sessionToken: string; expiresAt: Date }
  | { error: string; status: number; workspaces?: Array<{ ownerId: string; label: string }> }
> {
  const email = opts.email.trim().toLowerCase();
  if (opts.ownerId) {
    const result = await loginPropertyTenant({
      ownerId: opts.ownerId,
      email,
      password: opts.password,
    });
    if ("error" in result) return result;
    return { ownerId: opts.ownerId, ...result };
  }

  const matches = await prisma.propertyTenant.findMany({
    where: { email, archivedAt: null, passwordHash: { not: null } },
    select: {
      id: true,
      ownerId: true,
      owner: {
        select: {
          salonName: true,
          name: true,
          propertiesModuleEnabled: true,
          propertyPortalConfig: { select: { portalDisplayName: true } },
        },
      },
    },
    take: 10,
  });
  const enabled = matches.filter((m) => m.owner.propertiesModuleEnabled);
  if (enabled.length === 0) {
    return { error: "Invalid email or password.", status: 401 };
  }
  if (enabled.length > 1) {
    return {
      error: "Choose which property portal to sign in to.",
      status: 409,
      workspaces: enabled.map((m) => ({
        ownerId: m.ownerId,
        label:
          m.owner.propertyPortalConfig?.portalDisplayName?.trim() ||
          m.owner.salonName?.trim() ||
          m.owner.name?.trim() ||
          "Property portal",
      })),
    };
  }

  const only = enabled[0]!;
  const result = await loginPropertyTenant({
    ownerId: only.ownerId,
    email,
    password: opts.password,
  });
  if ("error" in result) return result;
  return { ownerId: only.ownerId, ...result };
}

/** Confirm the authenticated tenant is a party on the lease in this workspace. */
export async function tenantHasLeaseAccess(opts: {
  ownerId: string;
  tenantId: string;
  leaseId: string;
}): Promise<boolean> {
  const row = await prisma.propertyLeaseTenant.findFirst({
    where: {
      tenantId: opts.tenantId,
      leaseId: opts.leaseId,
      lease: { ownerId: opts.ownerId, archivedAt: null },
    },
    select: { id: true },
  });
  return Boolean(row);
}
