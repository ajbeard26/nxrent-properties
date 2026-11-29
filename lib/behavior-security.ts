import "server-only";
import crypto from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { friendlyDeviceLabel } from "@/lib/friendly-user-agent";
import { maskIpAddress } from "@/lib/mask-ip";
import {
  getBehaviorSecurityConfig,
  type BehaviorSecurityConfig,
} from "@/lib/behavior-security-config";

export type BehaviorScope = "UBA" | "UEBA";
export type BehaviorSeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type BehaviorStatus = "OPEN" | "ACKNOWLEDGED" | "RESOLVED";
export type BehaviorEntityType = "USER" | "DEVICE" | "OWNER_WORKSPACE" | "SESSION";

export type AuthSecurityEventKind =
  | "login_failed"
  | "login_success"
  | "new_device_signin"
  | "password_changed"
  | "two_step_disabled"
  | "account_secured";

export type SupportingBehaviorEvent = {
  at: string;
  kind: string;
  summary: string;
  entityType?: string;
  entityId?: string | null;
  entityLabel?: string | null;
};

function dayKey(at: Date): string {
  return at.toISOString().slice(0, 10);
}

function fingerprint(parts: string[]): string {
  return crypto.createHash("sha256").update(parts.join("|"), "utf8").digest("hex").slice(0, 48);
}

function localHour(at: Date, timeZone?: string | null): number | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      hour12: false,
      timeZone: timeZone?.trim() || "UTC",
    }).formatToParts(at);
    const hour = Number(parts.find((p) => p.type === "hour")?.value);
    return Number.isFinite(hour) ? hour % 24 : null;
  } catch {
    return at.getUTCHours();
  }
}

export async function recordAuthSecurityEvent(input: {
  kind: AuthSecurityEventKind;
  userId?: string | null;
  ownerId?: string | null;
  email?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  uaHash?: string | null;
  summary: string;
  meta?: Record<string, unknown> | null;
  occurredAt?: Date;
  entityType?: BehaviorEntityType;
  entityId?: string | null;
  entityLabel?: string | null;
}): Promise<{ id: string }> {
  const device = friendlyDeviceLabel(input.userAgent ?? null);
  const deviceLabel =
    input.userAgent?.trim()
      ? `${device.title} · ${device.subtitle}`
      : input.entityLabel?.trim() || null;
  const entityType = input.entityType || (input.userId ? "USER" : "SESSION");
  const entityId = input.entityId || input.userId || input.uaHash || null;
  const entityLabel =
    input.entityLabel ||
    (entityType === "DEVICE" ? deviceLabel : null) ||
    (input.email?.trim() ? input.email.trim().toLowerCase() : null);

  const row = await prisma.authSecurityEvent.create({
    data: {
      kind: input.kind,
      entityType,
      entityId: entityId?.slice(0, 80) || null,
      entityLabel: entityLabel?.slice(0, 200) || null,
      userId: input.userId || null,
      ownerId: input.ownerId || null,
      emailNormalized: input.email?.trim().toLowerCase().slice(0, 320) || null,
      ipMasked: maskIpAddress(input.ip),
      uaHash: input.uaHash?.slice(0, 64) || null,
      deviceLabel: deviceLabel?.slice(0, 120) || null,
      summary: input.summary.trim().slice(0, 500),
      meta: (input.meta ?? undefined) as Prisma.InputJsonValue | undefined,
      occurredAt: input.occurredAt ?? new Date(),
    },
    select: { id: true },
  });
  return row;
}

async function upsertBehaviorAlert(input: {
  fingerprint: string;
  scope: BehaviorScope;
  severity: BehaviorSeverity;
  ruleId: string;
  ruleTitle: string;
  ruleExplanation: string;
  observedSummary: string;
  expectedSummary?: string | null;
  sparseData?: boolean;
  entityType: BehaviorEntityType;
  entityId?: string | null;
  entityLabel?: string | null;
  userId?: string | null;
  ownerId?: string | null;
  triggeredAt: Date;
  supportingEvents: SupportingBehaviorEvent[];
  relatedEntityLabels?: string[];
}): Promise<void> {
  const existing = await prisma.behaviorSecurityAlert.findUnique({
    where: { fingerprint: input.fingerprint },
    select: { id: true, status: true, eventCount: true, supportingEvents: true },
  });

  const priorEvents = Array.isArray(existing?.supportingEvents)
    ? (existing!.supportingEvents as SupportingBehaviorEvent[])
    : [];
  const mergedEvents = [...priorEvents, ...input.supportingEvents]
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(-40);

  if (!existing) {
    await prisma.behaviorSecurityAlert.create({
      data: {
        fingerprint: input.fingerprint,
        scope: input.scope,
        severity: input.severity,
        status: "OPEN",
        ruleId: input.ruleId,
        ruleTitle: input.ruleTitle,
        ruleExplanation: input.ruleExplanation,
        observedSummary: input.observedSummary,
        expectedSummary: input.expectedSummary || null,
        sparseData: Boolean(input.sparseData),
        entityType: input.entityType,
        entityId: input.entityId || null,
        entityLabel: input.entityLabel || null,
        userId: input.userId || null,
        ownerId: input.ownerId || null,
        triggeredAt: input.triggeredAt,
        lastSeenAt: input.triggeredAt,
        eventCount: Math.max(1, input.supportingEvents.length),
        supportingEvents: mergedEvents as unknown as Prisma.InputJsonValue,
        relatedEntityLabels: (input.relatedEntityLabels || []) as Prisma.InputJsonValue,
      },
    });
    return;
  }

  // Reopen if previously resolved/acked and the signal fires again.
  await prisma.behaviorSecurityAlert.update({
    where: { id: existing.id },
    data: {
      severity: input.severity,
      status: existing.status === "RESOLVED" ? "OPEN" : existing.status,
      observedSummary: input.observedSummary,
      expectedSummary: input.expectedSummary || null,
      sparseData: Boolean(input.sparseData),
      lastSeenAt: input.triggeredAt,
      eventCount: existing.eventCount + Math.max(1, input.supportingEvents.length),
      supportingEvents: mergedEvents as unknown as Prisma.InputJsonValue,
      relatedEntityLabels: (input.relatedEntityLabels || []) as Prisma.InputJsonValue,
      entityLabel: input.entityLabel || null,
    },
  });
}

async function recentFailedCount(userId: string, since: Date): Promise<number> {
  return prisma.authSecurityEvent.count({
    where: { userId, kind: "login_failed", occurredAt: { gte: since } },
  });
}

async function resolveOwnerTimeZone(ownerId: string | null | undefined): Promise<string | null> {
  if (!ownerId) return null;
  const owner = await prisma.salonOwner.findUnique({
    where: { id: ownerId },
    select: { timeZone: true },
  });
  return owner?.timeZone?.trim() || null;
}

/** Run detectors for a freshly recorded auth event. Detection-only — never locks accounts. */
export async function evaluateBehaviorSecurity(input: {
  kind: AuthSecurityEventKind;
  userId?: string | null;
  ownerId?: string | null;
  email?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  uaHash?: string | null;
  occurredAt?: Date;
  meta?: Record<string, unknown> | null;
}): Promise<void> {
  if (!input.userId) return;
  const cfg = await getBehaviorSecurityConfig();
  const at = input.occurredAt ?? new Date();
  const device = friendlyDeviceLabel(input.userAgent ?? null);
  const deviceLabel = input.userAgent?.trim() ? `${device.title} · ${device.subtitle}` : "Unavailable";
  const ipMasked = maskIpAddress(input.ip) || "Unavailable";
  const emailLabel = input.email?.trim().toLowerCase() || input.userId;

  if (input.kind === "login_failed") {
    const fails = Number(input.meta?.failCount) || 0;
    if (cfg.failedLoginAlertCounts.includes(fails)) {
      await upsertBehaviorAlert({
        fingerprint: fingerprint(["uba.failed_logins", input.userId, dayKey(at), String(fails)]),
        scope: "UBA",
        severity: fails >= 10 ? "HIGH" : fails >= 5 ? "MEDIUM" : "LOW",
        ruleId: "uba.failed_logins",
        ruleTitle: "Repeated failed sign-ins",
        ruleExplanation:
          "Flags an account after repeated failed password attempts within the configured window.",
        observedSummary: `${fails} failed sign-in attempts recorded for ${emailLabel}.`,
        expectedSummary: "Occasional typos; sustained failures are uncommon for a single account.",
        entityType: "USER",
        entityId: input.userId,
        entityLabel: emailLabel,
        userId: input.userId,
        ownerId: input.ownerId,
        triggeredAt: at,
        supportingEvents: [
          {
            at: at.toISOString(),
            kind: "login_failed",
            summary: `Failed sign-in #${fails} · ${deviceLabel} · ${ipMasked}`,
            entityType: "USER",
            entityId: input.userId,
            entityLabel: emailLabel,
          },
        ],
      });
    }
    return;
  }

  if (input.kind === "login_success" || input.kind === "new_device_signin") {
    await evaluateSuccessPatterns({
      cfg,
      at,
      userId: input.userId,
      ownerId: input.ownerId || null,
      emailLabel,
      deviceLabel,
      ipMasked,
      uaHash: input.uaHash || null,
      isFirstDevice: input.kind === "new_device_signin" || Boolean(input.meta?.firstSeenDevice),
    });
    return;
  }

  if (input.kind === "password_changed" || input.kind === "two_step_disabled" || input.kind === "account_secured") {
    await evaluatePrivilegedChangeCorrelation({
      cfg,
      at,
      userId: input.userId,
      ownerId: input.ownerId || null,
      emailLabel,
      deviceLabel,
      kind: input.kind,
    });
  }
}

async function evaluateSuccessPatterns(opts: {
  cfg: BehaviorSecurityConfig;
  at: Date;
  userId: string;
  ownerId: string | null;
  emailLabel: string;
  deviceLabel: string;
  ipMasked: string;
  uaHash: string | null;
  isFirstDevice: boolean;
}) {
  const failWindowStart = new Date(
    opts.at.getTime() - opts.cfg.failedThenSuccessWindowMinutes * 60 * 1000,
  );
  const failCount = await recentFailedCount(opts.userId, failWindowStart);
  if (failCount >= Math.min(...opts.cfg.failedLoginAlertCounts)) {
    await upsertBehaviorAlert({
      fingerprint: fingerprint(["ueba.fail_then_success", opts.userId, dayKey(opts.at)]),
      scope: "UEBA",
      severity: failCount >= 10 ? "CRITICAL" : "HIGH",
      ruleId: "ueba.fail_then_success",
      ruleTitle: "Successful sign-in after repeated failures",
      ruleExplanation:
        "Correlates a successful authentication with a recent burst of failed password attempts on the same account.",
      observedSummary: `Successful sign-in after ${failCount} failures in the last ${opts.cfg.failedThenSuccessWindowMinutes} minutes.`,
      expectedSummary: "Users usually succeed without a dense failure streak immediately beforehand.",
      entityType: "USER",
      entityId: opts.userId,
      entityLabel: opts.emailLabel,
      userId: opts.userId,
      ownerId: opts.ownerId,
      triggeredAt: opts.at,
      supportingEvents: [
        {
          at: opts.at.toISOString(),
          kind: "login_success",
          summary: `Success after ${failCount} failures · ${opts.deviceLabel} · ${opts.ipMasked}`,
          entityType: "USER",
          entityId: opts.userId,
          entityLabel: opts.emailLabel,
        },
      ],
      relatedEntityLabels: [opts.deviceLabel, opts.ipMasked].filter(Boolean),
    });
  }

  if (opts.isFirstDevice) {
    await upsertBehaviorAlert({
      fingerprint: fingerprint([
        "uba.first_device",
        opts.userId,
        opts.uaHash || opts.deviceLabel,
        dayKey(opts.at),
      ]),
      scope: "UBA",
      severity: "MEDIUM",
      ruleId: "uba.first_device",
      ruleTitle: "First-seen device sign-in",
      ruleExplanation: "The account authenticated from a browser/device fingerprint not seen on prior successful logins.",
      observedSummary: `First-seen device signed in: ${opts.deviceLabel}.`,
      expectedSummary: "Most sign-ins reuse a previously observed browser for the account.",
      entityType: "DEVICE",
      entityId: opts.uaHash || opts.userId,
      entityLabel: opts.deviceLabel,
      userId: opts.userId,
      ownerId: opts.ownerId,
      triggeredAt: opts.at,
      supportingEvents: [
        {
          at: opts.at.toISOString(),
          kind: "new_device_signin",
          summary: `First-seen device · ${opts.deviceLabel} · ${opts.ipMasked}`,
          entityType: "DEVICE",
          entityId: opts.uaHash,
          entityLabel: opts.deviceLabel,
        },
      ],
      relatedEntityLabels: [opts.emailLabel],
    });
  }

  const timeZone = await resolveOwnerTimeZone(opts.ownerId);
  const hour = localHour(opts.at, timeZone);
  if (hour == null) return;

  const history = await prisma.authSecurityEvent.findMany({
    where: {
      userId: opts.userId,
      kind: { in: ["login_success", "new_device_signin"] },
      occurredAt: { lt: opts.at },
    },
    orderBy: { occurredAt: "desc" },
    take: 40,
    select: { occurredAt: true },
  });

  if (history.length < opts.cfg.minSignInsForHourBaseline) {
    // Sparse / new account — do not raise unusual-hour production alert.
    return;
  }

  const outsideBand =
    hour < opts.cfg.unusualHourStartLocal || hour >= opts.cfg.unusualHourEndLocal;
  if (!outsideBand) return;

  await upsertBehaviorAlert({
    fingerprint: fingerprint(["uba.unusual_hour", opts.userId, dayKey(opts.at)]),
    scope: "UBA",
    severity: "LOW",
    ruleId: "uba.unusual_hour",
    ruleTitle: "Sign-in outside usual hours",
    ruleExplanation:
      "Uses a simple local-hour band once the account has enough successful sign-in history. Sparse accounts are skipped.",
    observedSummary: `Sign-in at local hour ${hour} (${timeZone || "UTC"}) outside ${opts.cfg.unusualHourStartLocal}:00–${opts.cfg.unusualHourEndLocal}:00.`,
    expectedSummary: `Typical sign-ins fall between ${opts.cfg.unusualHourStartLocal}:00 and ${opts.cfg.unusualHourEndLocal}:00 local time after baseline is established.`,
    sparseData: false,
    entityType: "USER",
    entityId: opts.userId,
    entityLabel: opts.emailLabel,
    userId: opts.userId,
    ownerId: opts.ownerId,
    triggeredAt: opts.at,
    supportingEvents: [
      {
        at: opts.at.toISOString(),
        kind: "login_success",
        summary: `Unusual hour ${hour} · ${opts.deviceLabel}`,
        entityType: "USER",
        entityId: opts.userId,
        entityLabel: opts.emailLabel,
      },
    ],
  });
}

async function evaluatePrivilegedChangeCorrelation(opts: {
  cfg: BehaviorSecurityConfig;
  at: Date;
  userId: string;
  ownerId: string | null;
  emailLabel: string;
  deviceLabel: string;
  kind: AuthSecurityEventKind;
}) {
  const since = new Date(opts.at.getTime() - opts.cfg.firstDevicePrivilegedWindowMinutes * 60 * 1000);
  const firstDevice = await prisma.authSecurityEvent.findFirst({
    where: {
      userId: opts.userId,
      kind: "new_device_signin",
      occurredAt: { gte: since, lte: opts.at },
    },
    orderBy: { occurredAt: "desc" },
    select: {
      occurredAt: true,
      deviceLabel: true,
      uaHash: true,
      entityLabel: true,
      summary: true,
    },
  });
  if (!firstDevice) return;

  const deviceLabel = firstDevice.deviceLabel || firstDevice.entityLabel || opts.deviceLabel;
  await upsertBehaviorAlert({
    fingerprint: fingerprint([
      "ueba.first_device_privileged",
      opts.userId,
      firstDevice.uaHash || deviceLabel,
      dayKey(opts.at),
    ]),
    scope: "UEBA",
    severity: opts.kind === "password_changed" || opts.kind === "account_secured" ? "HIGH" : "MEDIUM",
    ruleId: "ueba.first_device_privileged",
    ruleTitle: "Privileged change after first-seen device",
    ruleExplanation:
      "Correlates a first-seen device sign-in with a later privileged account change (password, 2-step, or lock-down) in the configured window.",
    observedSummary: `${opts.kind.replace(/_/g, " ")} occurred within ${opts.cfg.firstDevicePrivilegedWindowMinutes} minutes of a first-seen device sign-in (${deviceLabel}).`,
    expectedSummary: "Privileged changes usually happen from already-known devices for the account.",
    entityType: "USER",
    entityId: opts.userId,
    entityLabel: opts.emailLabel,
    userId: opts.userId,
    ownerId: opts.ownerId,
    triggeredAt: opts.at,
    supportingEvents: [
      {
        at: firstDevice.occurredAt.toISOString(),
        kind: "new_device_signin",
        summary: firstDevice.summary,
        entityType: "DEVICE",
        entityId: firstDevice.uaHash,
        entityLabel: deviceLabel,
      },
      {
        at: opts.at.toISOString(),
        kind: opts.kind,
        summary: `${opts.kind.replace(/_/g, " ")} · ${opts.deviceLabel}`,
        entityType: "USER",
        entityId: opts.userId,
        entityLabel: opts.emailLabel,
      },
    ],
    relatedEntityLabels: [deviceLabel],
  });
}

/** Record telemetry + evaluate detectors. Safe to fire-and-forget. */
export async function ingestAuthSecuritySignal(input: {
  kind: AuthSecurityEventKind;
  userId?: string | null;
  ownerId?: string | null;
  email?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  uaHash?: string | null;
  summary: string;
  meta?: Record<string, unknown> | null;
  occurredAt?: Date;
  firstSeenDevice?: boolean;
}): Promise<void> {
  const occurredAt = input.occurredAt ?? new Date();
  await recordAuthSecurityEvent({
    kind: input.kind,
    userId: input.userId,
    ownerId: input.ownerId,
    email: input.email,
    ip: input.ip,
    userAgent: input.userAgent,
    uaHash: input.uaHash,
    summary: input.summary,
    meta: {
      ...(input.meta || {}),
      ...(input.firstSeenDevice ? { firstSeenDevice: true } : {}),
    },
    occurredAt,
    entityType: input.firstSeenDevice || input.kind === "new_device_signin" ? "DEVICE" : "USER",
    entityId: input.firstSeenDevice ? input.uaHash || input.userId : input.userId,
    entityLabel: input.firstSeenDevice
      ? friendlyDeviceLabel(input.userAgent ?? null).title
      : input.email,
  });
  await evaluateBehaviorSecurity({
    kind: input.kind,
    userId: input.userId,
    ownerId: input.ownerId,
    email: input.email,
    ip: input.ip,
    userAgent: input.userAgent,
    uaHash: input.uaHash,
    occurredAt,
    meta: {
      ...(input.meta || {}),
      ...(input.firstSeenDevice ? { firstSeenDevice: true } : {}),
    },
  });
}
