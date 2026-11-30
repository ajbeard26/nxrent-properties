import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { timingSafeEqualString } from "@/lib/timing-safe-string";

const KEY_PREFIX = "nxprop_";

export function hashPropertyApiSecret(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

export function generatePropertyApiSecret(): { plaintext: string; prefix: string; hash: string } {
  const raw = randomBytes(32).toString("base64url");
  const plaintext = `${KEY_PREFIX}${raw}`;
  const prefix = plaintext.slice(0, 12);
  return { plaintext, prefix, hash: hashPropertyApiSecret(plaintext) };
}

export async function createPropertyApiKey(opts: {
  ownerId: string;
  name: string;
}): Promise<{ id: string; name: string; keyPrefix: string; secret: string; createdAt: Date }> {
  const generated = generatePropertyApiSecret();
  const row = await prisma.propertyApiKey.create({
    data: {
      ownerId: opts.ownerId,
      name: opts.name.slice(0, 120),
      keyPrefix: generated.prefix,
      secretHash: generated.hash,
    },
    select: { id: true, name: true, keyPrefix: true, createdAt: true },
  });
  return { ...row, secret: generated.plaintext };
}

export async function rotatePropertyApiKey(opts: {
  ownerId: string;
  keyId: string;
}): Promise<{ id: string; name: string; keyPrefix: string; secret: string; createdAt: Date } | null> {
  const existing = await prisma.propertyApiKey.findFirst({
    where: { id: opts.keyId, ownerId: opts.ownerId, revokedAt: null },
    select: { id: true, name: true },
  });
  if (!existing) return null;

  await prisma.propertyApiKey.update({
    where: { id: existing.id },
    data: { revokedAt: new Date() },
  });

  return createPropertyApiKey({ ownerId: opts.ownerId, name: existing.name });
}

export async function revokePropertyApiKey(opts: { ownerId: string; keyId: string }): Promise<boolean> {
  const result = await prisma.propertyApiKey.updateMany({
    where: { id: opts.keyId, ownerId: opts.ownerId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count === 1;
}

/** Permanently remove an API key row (active or revoked). */
export async function deletePropertyApiKey(opts: { ownerId: string; keyId: string }): Promise<boolean> {
  const result = await prisma.propertyApiKey.deleteMany({
    where: { id: opts.keyId, ownerId: opts.ownerId },
  });
  return result.count === 1;
}

export type PropertyApiKeyAuth = {
  ownerId: string;
  keyId: string;
  propertiesModuleEnabled: boolean;
};

/** Resolve a Bearer nxprop_… key to a workspace. Does not grant tenant access by itself. */
export async function authenticatePropertyApiKey(rawHeader: string | null): Promise<PropertyApiKeyAuth | null> {
  if (!rawHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(rawHeader.trim());
  const token = (match?.[1] ?? rawHeader).trim();
  if (!token.startsWith(KEY_PREFIX) || token.length < 20) return null;

  const prefix = token.slice(0, 12);
  const candidates = await prisma.propertyApiKey.findMany({
    where: { keyPrefix: prefix, revokedAt: null },
    select: {
      id: true,
      ownerId: true,
      secretHash: true,
      owner: { select: { propertiesModuleEnabled: true } },
    },
    take: 8,
  });

  const hash = hashPropertyApiSecret(token);
  for (const row of candidates) {
    if (!timingSafeEqualString(row.secretHash, hash)) continue;
    void prisma.propertyApiKey
      .update({ where: { id: row.id }, data: { lastUsedAt: new Date() } })
      .catch(() => {});
    return {
      ownerId: row.ownerId,
      keyId: row.id,
      propertiesModuleEnabled: row.owner.propertiesModuleEnabled,
    };
  }
  return null;
}
