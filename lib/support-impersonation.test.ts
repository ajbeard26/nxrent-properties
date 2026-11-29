import assert from "node:assert/strict";
import test from "node:test";

process.env.AUTH_SECRET ||= "support-audit-test-secret-at-least-32-characters";

test("support audit tokens preserve signed read-only session claims", async () => {
  const {
    createSupportImpersonationToken,
    verifySupportImpersonationToken,
  } = await import("./support-impersonation");
  const startedAt = new Date();
  const expiresAt = new Date(startedAt.getTime() + 30 * 60_000);
  const claims = {
    kind: "support_audit" as const,
    sessionId: "audit-session-1",
    actorUserId: "admin-1",
    actorEmail: "staff@nxrent.com",
    targetUserId: "owner-user-1",
    targetId: "owner-1",
    targetType: "OWNER" as const,
    targetName: "Example Salon",
    reason: "Login support: Confirm the dashboard opens correctly.",
    mode: "READ_ONLY" as const,
    startedAt: startedAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
  };

  const token = createSupportImpersonationToken(claims, 30);
  const verified = verifySupportImpersonationToken(token);

  assert.ok(verified);
  assert.equal(verified.sessionId, claims.sessionId);
  assert.equal(verified.actorUserId, claims.actorUserId);
  assert.equal(verified.targetUserId, claims.targetUserId);
  assert.equal(verified.mode, "READ_ONLY");
});

test("support audit tokens reject tampering", async () => {
  const {
    createSupportImpersonationToken,
    verifySupportImpersonationToken,
  } = await import("./support-impersonation");
  const now = new Date();
  const token = createSupportImpersonationToken(
    {
      kind: "support_audit",
      sessionId: "audit-session-2",
      actorUserId: "admin-1",
      actorEmail: "staff@nxrent.com",
      targetUserId: "renter-user-1",
      targetId: "renter-1",
      targetType: "RENTER",
      targetName: "Example Renter",
      reason: "Payment support: Review the renter invoice screen.",
      mode: "READ_ONLY",
      startedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 15 * 60_000).toISOString(),
    },
    15,
  );
  const [header, payload, signature] = token.split(".");
  const changedPayload = `${payload?.slice(0, -1)}${payload?.endsWith("a") ? "b" : "a"}`;

  assert.equal(
    verifySupportImpersonationToken(`${header}.${changedPayload}.${signature}`),
    null,
  );
});
