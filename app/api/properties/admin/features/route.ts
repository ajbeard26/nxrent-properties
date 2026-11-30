import {
  AGREEMENTS_FEATURE_FLAG_KEY,
  agreementsFeatureEnvOverride,
  isAgreementsFeatureEnabled,
  setAgreementsFeatureEnabled,
} from "@/lib/agreements/feature";
import { InputValidationError, readJsonObject } from "@/lib/api-input";
import { limitAuthenticatedRequest } from "@/lib/authenticated-rate-limit";
import { prisma } from "@/lib/prisma";
import { recordOwnerWorkspaceAudit } from "@/lib/owner-workspace-audit";
import { gatePropertiesOwnerApi, noStoreJson } from "@/lib/properties-owner-gate";

/** Product feature flags for Properties admins (primary owner / settings permission). */
export async function GET(req: Request) {
  const gated = await gatePropertiesOwnerApi(req, "properties.settings");
  if ("error" in gated) return gated.error;

  const [agreementsEnabled, envOverride] = await Promise.all([
    isAgreementsFeatureEnabled(),
    Promise.resolve(agreementsFeatureEnvOverride()),
  ]);

  return noStoreJson({
    features: {
      agreements: {
        key: AGREEMENTS_FEATURE_FLAG_KEY,
        enabled: agreementsEnabled,
        envOverride,
        canToggle: envOverride == null,
      },
    },
  });
}

export async function PATCH(req: Request) {
  const gated = await gatePropertiesOwnerApi(req, "properties.settings");
  if ("error" in gated) return gated.error;
  const { ctx } = gated;

  const limited = await limitAuthenticatedRequest(req, "properties-admin-features", ctx.actorUserId, {
    perIp: 20,
    perUser: 15,
    windowMs: 60_000,
  });
  if (limited) return limited;

  if (agreementsFeatureEnvOverride() != null) {
    return noStoreJson(
      { error: "Agreements is locked by NXRENT_AGREEMENTS_ENABLED on this host." },
      { status: 409 },
    );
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

  if (typeof body.agreementsEnabled !== "boolean") {
    return noStoreJson({ error: "agreementsEnabled (boolean) is required." }, { status: 400 });
  }

  await setAgreementsFeatureEnabled(body.agreementsEnabled);

  await recordOwnerWorkspaceAudit(prisma, {
    ownerId: ctx.ownerId,
    actorUserId: ctx.actorUserId,
    action: "properties.admin.agreements_flag",
    meta: { enabled: body.agreementsEnabled },
  });

  return noStoreJson({
    ok: true,
    features: {
      agreements: {
        key: AGREEMENTS_FEATURE_FLAG_KEY,
        enabled: body.agreementsEnabled,
        envOverride: null,
        canToggle: true,
      },
    },
  });
}
