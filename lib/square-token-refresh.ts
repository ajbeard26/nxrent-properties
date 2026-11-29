import "server-only";
import { prisma } from "@/lib/prisma";
import { getSquareOAuthCredentials } from "@/lib/oauth-connect-config";
import { squareConnectBaseUrl } from "@/lib/square-connect-base-url";
import {
  sealOwnerPaymentSecretsForWrite,
  unsealOwnerPaymentSecrets,
} from "@/lib/owner-payment-secrets";
import { squareTokenNeedsRefresh } from "@/lib/square-token-refresh-helpers";

type SquareTokenOwner = {
  id: string;
  squareApplicationId: string | null;
  squareAccessToken: string | null;
  squareRefreshToken: string | null;
  squareTokenExpiresAt: Date | null;
  squareViaOAuthConnect: boolean;
};

type EnsureSquareAccessTokenResult =
  | { ok: true; accessToken: string; refreshed: boolean }
  | { ok: false; error: string; needsReconnect: boolean };


/**
 * Returns a usable Square access token for the salon.
 * For OAuth Connect owners, refreshes when nearing expiry when a refresh token exists.
 */
export async function ensureSquareAccessToken(
  owner: SquareTokenOwner,
): Promise<EnsureSquareAccessTokenResult> {
  const unsealed = unsealOwnerPaymentSecrets({
    squareAccessToken: owner.squareAccessToken,
    squareRefreshToken: owner.squareRefreshToken,
  });
  const access = unsealed.squareAccessToken?.trim() || "";
  if (!access) {
    return { ok: false, error: "Square is not connected.", needsReconnect: true };
  }

  if (!owner.squareViaOAuthConnect || !unsealed.squareRefreshToken?.trim()) {
    return { ok: true, accessToken: access, refreshed: false };
  }

  if (!squareTokenNeedsRefresh(owner.squareTokenExpiresAt)) {
    return { ok: true, accessToken: access, refreshed: false };
  }

  const { appId, appSecret } = await getSquareOAuthCredentials();
  if (!appId || !appSecret) {
    return {
      ok: false,
      error: "Square OAuth is not configured on the platform.",
      needsReconnect: false,
    };
  }

  const baseUrl = squareConnectBaseUrl(owner.squareApplicationId || appId);
  try {
    const tokenRes = await fetch(`${baseUrl}/oauth2/token`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Square-Version": "2024-01-18",
      },
      body: JSON.stringify({
        client_id: appId,
        client_secret: appSecret,
        grant_type: "refresh_token",
        refresh_token: unsealed.squareRefreshToken!.trim(),
      }),
    });

    if (!tokenRes.ok) {
      const body = await tokenRes.text().catch(() => "");
      console.error("[square-token-refresh] failed:", tokenRes.status, body.slice(0, 200));
      return {
        ok: false,
        error: "Square authorization expired. Reconnect Square under Settings → Providers.",
        needsReconnect: true,
      };
    }

    const tokenData = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_at?: string;
    };

    const nextAccess = tokenData.access_token?.trim() || "";
    if (!nextAccess) {
      return {
        ok: false,
        error: "Square did not return a renewed access token.",
        needsReconnect: true,
      };
    }

    const expiresAt = tokenData.expires_at ? new Date(tokenData.expires_at) : null;
    const sealed = sealOwnerPaymentSecretsForWrite({
      squareAccessToken: nextAccess,
      ...(tokenData.refresh_token ? { squareRefreshToken: tokenData.refresh_token } : {}),
    });
    await prisma.salonOwner.update({
      where: { id: owner.id },
      data: {
        squareAccessToken: sealed.squareAccessToken,
        ...(sealed.squareRefreshToken !== undefined
          ? { squareRefreshToken: sealed.squareRefreshToken }
          : {}),
        ...(expiresAt && !Number.isNaN(expiresAt.getTime())
          ? { squareTokenExpiresAt: expiresAt }
          : {}),
      },
    });

    return { ok: true, accessToken: nextAccess, refreshed: true };
  } catch (e) {
    console.error("[square-token-refresh] error:", e);
    return {
      ok: false,
      error: "Could not renew Square authorization. Try reconnecting under Settings → Providers.",
      needsReconnect: true,
    };
  }
}

/** Best-effort revoke of a Square OAuth access token. Never throws. */
export async function revokeSquareAccessToken(opts: {
  accessToken: string | null | undefined;
  applicationId?: string | null;
  strict?: boolean;
  onlyAccessToken?: boolean;
}): Promise<void> {
  const token = opts.accessToken?.trim();
  if (!token) return;
  try {
    const { appId, appSecret } = await getSquareOAuthCredentials();
      if (!appId || !appSecret) {
        if (opts.strict) throw new Error("Square OAuth credentials are required to confirm revocation");
        return;
      }
    const baseUrl = squareConnectBaseUrl(opts.applicationId || appId);
      const response = await fetch(`${baseUrl}/oauth2/revoke`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Square-Version": "2024-01-18",
        Authorization: `Client ${appSecret}`,
      },
      body: JSON.stringify({
        client_id: appId,
        access_token: token,
          ...(opts.onlyAccessToken ? { revoke_only_access_token: true } : {}),
      }),
        signal: AbortSignal.timeout(8_000),
      });
      if (opts.strict) {
        const { squareRevocationConfirmed } = await import("@/lib/owner-provider-disconnect");
        if (!squareRevocationConfirmed(response.status, await response.json().catch(() => null))) throw new Error("Square access revocation is not confirmed");
      }
    } catch (error) {
      if (opts.strict) throw error;
    /* best-effort */
  }
}
