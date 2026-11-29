import "server-only";
import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { ipv4Prefix24 } from "@/lib/request-geo";
import { notifyDualDelivery } from "@/lib/notify-dual-delivery";
import {
  sendAccountSecuredConfirmationEmail,
  sendNewSignInAlertEmail,
  sendSecurityAlertEmail,
} from "@/lib/email";
import { friendlyDeviceLabel } from "@/lib/friendly-user-agent";
import { assignPasswordResetToken, SECURITY_RECOVERY_EXPIRY_MS } from "@/lib/password-reset";
import { formatSecurityWhen } from "@/lib/security-sign-in-alert-format";
import {
  createSecuritySignInAlert,
  recentSignInAlertExists,
  type SecuritySignInAlertKind,
} from "@/lib/security-sign-in-alert";
import { ingestAuthSecuritySignal } from "@/lib/behavior-security";

const OWNER_SECURITY_HREF = "/settings?tab=account&section=security";
const ADMIN_SECURITY_HREF = "/admin/notifications";
const TENANT_SECURITY_HREF = "/portal/account?tab=security";

async function securityAlertHrefForUser(userId: string, override?: string) {
  if (override?.trim()) return override;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });
  if (user?.role === "ADMIN") return ADMIN_SECURITY_HREF;
  if (user?.role === "OWNER") return OWNER_SECURITY_HREF;
  if (user?.role === "TENANT") return TENANT_SECURITY_HREF;
  return "/notifications";
}

async function resolveAlertTimeZone(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      salonOwner: { select: { timeZone: true } },
      tenant: { select: { location: { select: { owner: { select: { timeZone: true } } } } } },
    },
  });
  return (
    user?.salonOwner?.timeZone?.trim() ||
    user?.tenant?.location?.owner?.timeZone?.trim() ||
    null
  );
}

function maskIpForDisplay(ip: string | null | undefined): string | null {
  const value = (ip || "").trim();
  if (!value) return null;
  const v4 = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\.(\d{1,3})$/.exec(value);
  if (v4) return `${v4[1]}.*`;
  if (value.includes(":")) {
    const parts = value.split(":").filter(Boolean);
    if (parts.length >= 2) return `${parts.slice(0, 2).join(":")}:*:*`;
  }
  return value.length > 18 ? `${value.slice(0, 18)}…` : value;
}

function locationLabel(country: string | null | undefined, region: string | null | undefined) {
  const c = (country || "").trim().toUpperCase();
  const r = (region || "").trim();
  if (c && r) return `${r}, ${c}`;
  if (c) return c;
  if (r) return r;
  return null;
}

async function notifySecurityAlert(
  userId: string,
  input: {
    title: string;
    body: string;
    summary?: string;
    details?: Array<[string, string]>;
    href?: string;
    ownerId?: string | null;
    secureHref?: string | null;
  },
) {
  const href = await securityAlertHrefForUser(userId, input.href);
  const summary = input.summary?.trim() || input.body;

  await notifyDualDelivery({
    userId,
    ownerId: input.ownerId,
    inApp: {
      title: input.title,
      body: summary,
      href,
      kind: "security_alert",
    },
  });

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, name: true, isActive: true },
  });
  if (!user?.isActive || !user.email?.trim()) return;

  await sendSecurityAlertEmail({
    to: user.email.trim(),
    name: user.name,
    subject: input.title,
    title: input.title.replace(/^Security alert:\s*/i, "") || "Security alert",
    summary,
    details: input.details,
    reviewHref: href,
    secureHref: input.secureHref ?? "/forgot-password",
    ownerId: input.ownerId,
  });
}

export function uaFingerprint(userAgent: string | null | undefined): string | null {
  const ua = (userAgent || "").trim();
  if (!ua) return null;
  return crypto.createHash("sha256").update(ua, "utf8").digest("hex").slice(0, 48);
}

type SecurityLoginSnapshot = {
  lastSecurityLoginAt: Date | null;
  lastSecurityLoginIp: string | null;
  lastSecurityLoginCountry: string | null;
  lastSecurityLoginRegion: string | null;
  lastSecurityLoginUaHash: string | null;
};

export async function notifyRepeatedFailedPasswordAttempts(
  userId: string,
  attempts: number,
  ownerId?: string | null,
) {
  let secureHref: string | null = "/forgot-password";
  try {
    const recoveryToken = await assignPasswordResetToken(userId, SECURITY_RECOVERY_EXPIRY_MS);
    secureHref = `/secure-account?token=${encodeURIComponent(recoveryToken)}&src=password_reset`;
  } catch (tokenErr) {
    console.error("notifyRepeatedFailedPasswordAttempts:secureToken", tokenErr);
  }

  await notifySecurityAlert(userId, {
    title: "Security alert: Multiple failed sign-in attempts",
    body: `There have been ${attempts} failed password attempts for your account in the last 30 minutes.`,
    summary: `There have been ${attempts} failed password attempts for your account in the last 30 minutes. If this wasn’t you, change your password.`,
    details: [
      ["Attempts", String(attempts)],
      ["Window", "Last 30 minutes"],
    ],
    ownerId,
    secureHref,
  });
}

export async function notifyAccountPasswordChanged(
  userId: string,
  via: "settings" | "recovery",
  ownerId?: string | null,
) {
  const summary =
    via === "recovery"
      ? "Your password was reset using an email recovery link. If this wasn’t you, contact support immediately."
      : "Your NXRENT sign-in password was just updated in account settings. If this wasn’t you, contact support immediately.";
  await notifySecurityAlert(userId, {
    title: "Security alert: Password changed",
    body: summary,
    summary,
    details: [["Changed via", via === "recovery" ? "Email recovery link" : "Account settings"]],
    ownerId,
  });
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });
  void ingestAuthSecuritySignal({
    kind: "password_changed",
    userId,
    ownerId,
    email: user?.email,
    summary: via === "recovery" ? "Password changed via recovery link" : "Password changed in settings",
    meta: { via },
  }).catch(() => {});
}

export async function notifyAccountSecuredFromSignInAlert(
  userId: string,
  actions: string[],
  ownerId?: string | null,
) {
  const href = await securityAlertHrefForUser(userId);
  const summary = `Your account was secured after a reported sign-in. ${actions.join(" ")}`;

  await notifyDualDelivery({
    userId,
    ownerId,
    inApp: {
      title: "Security alert: Account secured",
      body: summary,
      href,
      kind: "security_alert",
    },
  });

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, name: true, isActive: true },
  });
  if (!user?.isActive || !user.email?.trim()) return;

  await sendAccountSecuredConfirmationEmail({
    to: user.email.trim(),
    name: user.name,
    actions,
    reviewHref: href,
    ownerId,
  });
  void ingestAuthSecuritySignal({
    kind: "account_secured",
    userId,
    ownerId,
    email: user.email,
    summary: "Account secured after reported sign-in",
    meta: { actions },
  }).catch(() => {});
}

export async function notifyTwoStepVerificationDisabled(userId: string, ownerId?: string | null) {
  await notifySecurityAlert(userId, {
    title: "Security alert: 2-Step Verification turned off",
    body: "Optional 2-Step Verification was disabled on your account.",
    summary:
      "Optional 2-Step Verification was disabled on your account. If this wasn’t you, sign in and turn it back on from Account settings.",
    ownerId,
  });
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });
  void ingestAuthSecuritySignal({
    kind: "two_step_disabled",
    userId,
    ownerId,
    email: user?.email,
    summary: "2-step verification disabled",
  }).catch(() => {});
}

type NowSnapshot = {
  ip: string;
  country: string | null;
  region: string | null;
  uaHash: string | null;
  userAgent?: string | null;
  at?: Date;
  /** When true, skip “new device” alerts (remembered browser cookie is valid). */
  trustedDevice?: boolean;
};

type AnomalyKind = SecuritySignInAlertKind;

/** Compare last successful sign-in snapshot with this one; send at most one consolidated alert per login. */
export async function emitLoginAnomalyNotifications(input: {
  userId: string;
  prior: SecurityLoginSnapshot | null;
  now: NowSnapshot;
  ownerId?: string | null;
}): Promise<void> {
  const { userId, prior, now, ownerId } = input;
  if (!prior?.lastSecurityLoginAt) {
    return;
  }

  try {
    const kinds: AnomalyKind[] = [];

    const newDevice =
      Boolean(now.uaHash && prior.lastSecurityLoginUaHash && now.uaHash !== prior.lastSecurityLoginUaHash) &&
      !now.trustedDevice;
    if (newDevice) kinds.push("device");

    let locationAlert = false;
    if (now.country && prior.lastSecurityLoginCountry && now.country !== prior.lastSecurityLoginCountry) {
      locationAlert = true;
      kinds.push("country");
    }

    if (
      !locationAlert &&
      now.country &&
      prior.lastSecurityLoginCountry &&
      now.country === prior.lastSecurityLoginCountry &&
      now.region &&
      prior.lastSecurityLoginRegion &&
      now.region !== prior.lastSecurityLoginRegion
    ) {
      kinds.push("region");
    }

    if (
      !kinds.includes("country") &&
      !kinds.includes("region") &&
      !now.country &&
      !prior.lastSecurityLoginCountry &&
      prior.lastSecurityLoginIp &&
      now.ip &&
      prior.lastSecurityLoginIp !== now.ip
    ) {
      const a = ipv4Prefix24(prior.lastSecurityLoginIp);
      const b = ipv4Prefix24(now.ip);
      if (a && b && a !== b) kinds.push("network");
    }

    if (!kinds.length) return;

    // Primary kind for storage / dedupe preference: device > country > region > network
    const primaryKind: AnomalyKind = kinds.includes("device")
      ? "device"
      : kinds.includes("country")
        ? "country"
        : kinds.includes("region")
          ? "region"
          : "network";

    if (await recentSignInAlertExists({ userId, uaHash: now.uaHash, kind: primaryKind })) {
      return;
    }

    const device = friendlyDeviceLabel(now.userAgent ?? null);
    const at = now.at ?? new Date();
    const timeZone = await resolveAlertTimeZone(userId);
    const when = formatSecurityWhen(at, timeZone);
    const place = locationLabel(now.country, now.region);
    const ipDisplay = maskIpForDisplay(now.ip);

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, name: true, isActive: true },
    });
    if (!user?.isActive || !user.email?.trim()) return;

    const { token } = await createSecuritySignInAlert({
      userId,
      accountEmail: user.email.trim(),
      signedInAt: at,
      timeZone,
      deviceLabel: device.title,
      osLabel: device.subtitle,
      locationLabel: place,
      ipMasked: ipDisplay,
      uaHash: now.uaHash,
      kind: primaryKind,
    });

    const href = await securityAlertHrefForUser(userId);
    const secureHref = `/secure-account?token=${encodeURIComponent(token)}`;
    const summary =
      primaryKind === "country"
        ? `We detected a successful sign-in from ${now.country} (previous: ${prior.lastSecurityLoginCountry}).`
        : primaryKind === "region"
          ? `Your account signed in from a different region than last time (${now.region} vs ${prior.lastSecurityLoginRegion}).`
          : primaryKind === "device"
            ? "We detected a successful sign-in from a browser or device we haven’t seen on this account before."
            : "We detected a successful sign-in from a different IP network than your last session.";

    const details: Array<[string, string]> = [
      ["When", when],
      ["Browser", device.title || "Unavailable"],
      ["Operating system", device.subtitle || "Unavailable"],
      ["Approximate location", place || "Unavailable"],
      ["IP address", ipDisplay || "Unavailable"],
    ];
    if (kinds.length > 1) {
      details.push([
        "Why we alerted",
        kinds
          .map((k) =>
            k === "device"
              ? "New browser/device"
              : k === "country"
                ? "New country"
                : k === "region"
                  ? "New region"
                  : "New network",
          )
          .join(" · "),
      ]);
    }

    await notifyDualDelivery({
      userId,
      ownerId,
      inApp: {
        title: "Security alert: New sign-in",
        body: summary,
        href,
        kind: "security_alert",
      },
    });

    await sendNewSignInAlertEmail({
      to: user.email.trim(),
      name: user.name,
      accountEmail: user.email.trim(),
      details,
      reviewHref: href,
      secureHref,
      ownerId,
    });
  } catch (e) {
    console.error("emitLoginAnomalyNotifications", e);
  }
}
