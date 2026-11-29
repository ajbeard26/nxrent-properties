import "server-only";

import { prisma } from "@/lib/prisma";
import { friendlyDeviceLabel } from "@/lib/friendly-user-agent";
import { maskIpAddress } from "@/lib/mask-ip";
import { purgeExpiredTrustedDevices } from "@/lib/device-trust";
import { formatSecurityWhen } from "@/lib/security-sign-in-alert-format";

function formatSecurityLocation(
  country: string | null | undefined,
  region: string | null | undefined,
): string | null {
  const c = country?.trim();
  const r = region?.trim();
  if (c && r) return `${r}, ${c}`;
  if (c) return c;
  if (r) return r;
  return null;
}

type AccountSecurityAlertRow = {
  id: string;
  title: string;
  body: string | null;
  createdAt: string;
  createdAtLabel: string;
  readAt: string | null;
};

type AccountSecurityDeviceRow = {
  id: string;
  browser: string;
  os: string;
  createdAt: string;
  lastUsedAt: string | null;
  lastUsedAtLabel: string | null;
  expiresAt: string;
  isCurrent: boolean;
};

export type AccountSecuritySnapshot = {
  name: string | null;
  email: string;
  emailVerified: boolean;
  signInMethods: {
    password: boolean;
    google: boolean;
  };
  twoStepEnabled: boolean;
  twoStepSupported: boolean;
  rememberedDeviceCount: number;
  timeZone: string | null;
  lastSignIn: {
    at: string | null;
    atLabel: string | null;
    location: string | null;
    ipMasked: string | null;
  };
  lastActive: {
    at: string | null;
    atLabel: string | null;
    device: string | null;
  };
  recentAlerts: AccountSecurityAlertRow[];
  devices: AccountSecurityDeviceRow[];
  signInAlertsEnabled: true;
};

export async function loadAccountSecuritySnapshot(
  userId: string,
  opts?: { currentDeviceId?: string | null },
): Promise<AccountSecuritySnapshot | null> {
  await purgeExpiredTrustedDevices(userId);

  const now = new Date();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      name: true,
      email: true,
      password: true,
      googleSub: true,
      ownerEmailVerifiedAt: true,
      role: true,
      twoStepEnabled: true,
      twoStepTotpSecret: true,
      lastSecurityLoginAt: true,
      lastSecurityLoginIp: true,
      lastSecurityLoginCountry: true,
      lastSecurityLoginRegion: true,
      lastSeenAt: true,
      lastSeenUserAgent: true,
      salonOwner: { select: { timeZone: true } },
      tenant: { select: { location: { select: { owner: { select: { timeZone: true } } } } } },
    },
  });

  if (!user) return null;

  const timeZone =
    user.salonOwner?.timeZone?.trim() ||
    user.tenant?.location?.owner?.timeZone?.trim() ||
    null;

  const [devices, recentAlerts] = await Promise.all([
    prisma.userTrustedDevice.findMany({
      where: { userId, expiresAt: { gt: now } },
      orderBy: [{ lastUsedAt: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        userAgent: true,
        createdAt: true,
        lastUsedAt: true,
        expiresAt: true,
      },
    }),
    prisma.notification.findMany({
      where: {
        userId,
        title: { startsWith: "Security alert:" },
      },
      orderBy: { createdAt: "desc" },
      take: 12,
      select: {
        id: true,
        title: true,
        body: true,
        createdAt: true,
        readAt: true,
      },
    }),
  ]);

  const lastDevice = friendlyDeviceLabel(user.lastSeenUserAgent);
  const twoStepEnabled = Boolean(user.twoStepEnabled && user.twoStepTotpSecret);
  const hasPassword = Boolean(user.password);

  return {
    name: user.name,
    email: user.email,
    emailVerified: user.role === "OWNER" ? Boolean(user.ownerEmailVerifiedAt) : true,
    signInMethods: {
      password: hasPassword,
      google: Boolean(user.googleSub),
    },
    twoStepEnabled,
    twoStepSupported: hasPassword,
    rememberedDeviceCount: devices.length,
    timeZone,
    lastSignIn: {
      at: user.lastSecurityLoginAt?.toISOString() ?? null,
      atLabel: user.lastSecurityLoginAt
        ? formatSecurityWhen(user.lastSecurityLoginAt, timeZone)
        : null,
      location: formatSecurityLocation(user.lastSecurityLoginCountry, user.lastSecurityLoginRegion),
      ipMasked: maskIpAddress(user.lastSecurityLoginIp),
    },
    lastActive: {
      at: user.lastSeenAt?.toISOString() ?? null,
      atLabel: user.lastSeenAt ? formatSecurityWhen(user.lastSeenAt, timeZone) : null,
      device: user.lastSeenUserAgent ? `${lastDevice.title} on ${lastDevice.subtitle}` : null,
    },
    recentAlerts: recentAlerts.map((row) => ({
      id: row.id,
      title: row.title.replace(/^Security alert:\s*/i, ""),
      body: row.body,
      createdAt: row.createdAt.toISOString(),
      createdAtLabel: formatSecurityWhen(row.createdAt, timeZone),
      readAt: row.readAt?.toISOString() ?? null,
    })),
    devices: devices.map((d) => {
      const { title, subtitle } = friendlyDeviceLabel(d.userAgent);
      return {
        id: d.id,
        browser: title,
        os: subtitle,
        createdAt: d.createdAt.toISOString(),
        lastUsedAt: d.lastUsedAt?.toISOString() ?? null,
        lastUsedAtLabel: d.lastUsedAt ? formatSecurityWhen(d.lastUsedAt, timeZone) : null,
        expiresAt: d.expiresAt.toISOString(),
        isCurrent: Boolean(opts?.currentDeviceId && d.id === opts.currentDeviceId),
      };
    }),
    signInAlertsEnabled: true,
  };
}

function csvCell(value: string | null | undefined): string {
  const raw = value ?? "";
  if (/[",\n\r]/.test(raw)) return `"${raw.replace(/"/g, '""')}"`;
  return raw;
}

export function accountSecuritySnapshotToCsv(snapshot: AccountSecuritySnapshot): string {
  const lines: string[] = [];
  lines.push("NXRENT account security audit");
  lines.push(`Exported,${new Date().toISOString()}`);
  lines.push(`Name,${csvCell(snapshot.name)}`);
  lines.push(`Email,${csvCell(snapshot.email)}`);
  lines.push(`Email verified,${snapshot.emailVerified ? "Yes" : "No"}`);
  lines.push(
    `Sign-in methods,${csvCell(
      [
        snapshot.signInMethods.password ? "Password" : null,
        snapshot.signInMethods.google ? "Google" : null,
      ]
        .filter(Boolean)
        .join(" + ") || "None",
    )}`,
  );
  lines.push(`2-step verification,${snapshot.twoStepEnabled ? "On" : "Off"}`);
  lines.push(
    `Last sign-in,${csvCell(snapshot.lastSignIn.atLabel || snapshot.lastSignIn.at || "")}`,
  );
  lines.push(`Last sign-in location,${csvCell(snapshot.lastSignIn.location)}`);
  lines.push(`Last sign-in IP (masked),${csvCell(snapshot.lastSignIn.ipMasked)}`);
  lines.push(
    `Last active,${csvCell(snapshot.lastActive.atLabel || snapshot.lastActive.at || "")}`,
  );
  lines.push(`Last active device,${csvCell(snapshot.lastActive.device)}`);
  lines.push("");

  lines.push("Remembered browsers");
  lines.push("Browser,OS,Added,Last used,Expires,Current browser");
  for (const d of snapshot.devices) {
    lines.push(
      [
        csvCell(d.browser),
        csvCell(d.os),
        csvCell(new Date(d.createdAt).toISOString()),
        csvCell(d.lastUsedAt ? new Date(d.lastUsedAt).toISOString() : ""),
        csvCell(new Date(d.expiresAt).toISOString()),
        d.isCurrent ? "Yes" : "No",
      ].join(","),
    );
  }

  if (snapshot.recentAlerts.length > 0) {
    lines.push("");
    lines.push("Recent security activity");
    lines.push("When,Title,Body");
    for (const alert of snapshot.recentAlerts) {
      lines.push(
        [
          csvCell(alert.createdAtLabel || new Date(alert.createdAt).toISOString()),
          csvCell(alert.title),
          csvCell(alert.body),
        ].join(","),
      );
    }
  }

  return `${lines.join("\r\n")}\r\n`;
}
