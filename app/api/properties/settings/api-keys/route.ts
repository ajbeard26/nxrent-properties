import {
  asTrimmedString,
  InputValidationError,
  readJsonObject,
} from "@/lib/api-input";
import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";
import { prisma } from "@/lib/prisma";
import { recordOwnerWorkspaceAudit } from "@/lib/owner-workspace-audit";
import {
  createPropertyApiKey,
  deletePropertyApiKey,
  revokePropertyApiKey,
  rotatePropertyApiKey,
} from "@/lib/properties-api-keys";
import { gatePropertiesOwnerApi, noStoreJson } from "@/lib/properties-owner-gate";

export async function POST(req: Request) {
  const gated = await gatePropertiesOwnerApi(req, "properties.settings");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;

  const limited = await limitAuthenticatedRequest(req, "properties-api-keys", ctx.actorUserId, {
    perIp: 20,
    perUser: 10,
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
    const action = asTrimmedString(body.action, "action", { min: 1, max: 40 });

    if (action === "create") {
      const name = asTrimmedString(body.name, "name", { min: 1, max: 120 });
      const created = await createPropertyApiKey({ ownerId: ctx.ownerId, name });
      void recordOwnerWorkspaceAudit(prisma, {
        ownerId: ctx.ownerId,
        actorUserId: ctx.actorUserId,
        action: "properties.api_key.created",
        targetType: "propertyApiKey",
        targetId: created.id,
        meta: { name: created.name, keyPrefix: created.keyPrefix },
      });
      return noStoreJson({
        apiKey: {
          id: created.id,
          name: created.name,
          keyPrefix: created.keyPrefix,
          createdAt: created.createdAt.toISOString(),
        },
        secret: created.secret,
        warning: "Copy this secret now. It will not be shown again.",
      }, { status: 201 });
    }

    if (action === "rotate") {
      const keyId = asTrimmedString(body.keyId, "keyId", { min: 1, max: 80 });
      const rotated = await rotatePropertyApiKey({ ownerId: ctx.ownerId, keyId });
      if (!rotated) return noStoreJson({ error: "API key not found" }, { status: 404 });
      void recordOwnerWorkspaceAudit(prisma, {
        ownerId: ctx.ownerId,
        actorUserId: ctx.actorUserId,
        action: "properties.api_key.rotated",
        targetType: "propertyApiKey",
        targetId: rotated.id,
        meta: { previousKeyId: keyId, keyPrefix: rotated.keyPrefix },
      });
      return noStoreJson({
        apiKey: {
          id: rotated.id,
          name: rotated.name,
          keyPrefix: rotated.keyPrefix,
          createdAt: rotated.createdAt.toISOString(),
        },
        secret: rotated.secret,
        warning: "Copy this secret now. It will not be shown again. The previous key is revoked.",
      });
    }

    if (action === "revoke") {
      const keyId = asTrimmedString(body.keyId, "keyId", { min: 1, max: 80 });
      const ok = await revokePropertyApiKey({ ownerId: ctx.ownerId, keyId });
      if (!ok) return noStoreJson({ error: "API key not found or already revoked" }, { status: 404 });
      void recordOwnerWorkspaceAudit(prisma, {
        ownerId: ctx.ownerId,
        actorUserId: ctx.actorUserId,
        action: "properties.api_key.revoked",
        targetType: "propertyApiKey",
        targetId: keyId,
      });
      return noStoreJson({ ok: true });
    }

    if (action === "delete") {
      const keyId = asTrimmedString(body.keyId, "keyId", { min: 1, max: 80 });
      const ok = await deletePropertyApiKey({ ownerId: ctx.ownerId, keyId });
      if (!ok) return noStoreJson({ error: "API key not found" }, { status: 404 });
      void recordOwnerWorkspaceAudit(prisma, {
        ownerId: ctx.ownerId,
        actorUserId: ctx.actorUserId,
        action: "properties.api_key.deleted",
        targetType: "propertyApiKey",
        targetId: keyId,
      });
      return noStoreJson({ ok: true });
    }

    return noStoreJson({ error: "Unknown action" }, { status: 400 });
  } catch (error) {
    if (error instanceof InputValidationError) {
      return noStoreJson({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}
