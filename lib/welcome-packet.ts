import "server-only";
import { prisma } from "@/lib/prisma";
import { sendTenantWelcomePacketEmail } from "@/lib/email";
import { isNotificationChannelEnabled } from "@/lib/notification-preference-check";
import {
  asciiFileSlugForWelcomePacket,
  renderWelcomePacketPdfBuffer,
  type WelcomePacketPdfInput,
} from "@/lib/welcome-packet-pdf";

type WelcomePacketContent = {
  enabled: boolean;
  salonName: string;
  locationName: string;
  suiteName: string | null;
  renterName: string;
  moveInDate: string | null;
  wifi: string | null;
  parking: string | null;
  rules: string | null;
  contacts: string | null;
  sentAt: string | null;
  hasContent: boolean;
};

const tenantWelcomePacketSelect = {
  id: true,
  name: true,
  email: true,
  userId: true,
  emailNotificationsEnabled: true,
  moveInDate: true,
  welcomePacketSentAt: true,
  suite: { select: { name: true } },
  location: {
    select: {
      name: true,
      owner: {
        select: {
          id: true,
          salonName: true,
          name: true,
          welcomePacketEnabled: true,
          welcomePacketWifi: true,
          welcomePacketParking: true,
          welcomePacketRules: true,
          welcomePacketContacts: true,
        },
      },
    },
  },
} as const;

function packetHasBody(input: {
  wifi: string | null;
  parking: string | null;
  rules: string | null;
  contacts: string | null;
}): boolean {
  return Boolean(
    input.wifi?.trim() || input.parking?.trim() || input.rules?.trim() || input.contacts?.trim(),
  );
}

function toPdfInput(
  tenant: {
    name: string;
    moveInDate: Date | null;
    suite: { name: string } | null;
    location: { name: string; owner: { salonName: string | null; name: string | null; welcomePacketWifi: string | null; welcomePacketParking: string | null; welcomePacketRules: string | null; welcomePacketContacts: string | null } };
  },
): WelcomePacketPdfInput {
  const owner = tenant.location.owner;
  const salonName = owner.salonName?.trim() || owner.name?.trim() || "Your salon";
  return {
    salonName,
    renterName: tenant.name,
    locationName: tenant.location.name,
    suiteName: tenant.suite?.name ?? null,
    moveInDate: tenant.moveInDate,
    wifi: owner.welcomePacketWifi,
    parking: owner.welcomePacketParking,
    rules: owner.welcomePacketRules,
    contacts: owner.welcomePacketContacts,
  };
}

export async function loadWelcomePacketForTenant(tenantId: string): Promise<WelcomePacketContent | null> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: tenantWelcomePacketSelect,
  });
  if (!tenant) return null;

  const owner = tenant.location.owner;
  const salonName = owner.salonName?.trim() || owner.name?.trim() || "Your salon";
  const body = {
    wifi: owner.welcomePacketWifi,
    parking: owner.welcomePacketParking,
    rules: owner.welcomePacketRules,
    contacts: owner.welcomePacketContacts,
  };

  return {
    enabled: owner.welcomePacketEnabled,
    salonName,
    locationName: tenant.location.name,
    suiteName: tenant.suite?.name ?? null,
    renterName: tenant.name,
    moveInDate: tenant.moveInDate?.toISOString() ?? null,
    wifi: body.wifi,
    parking: body.parking,
    rules: body.rules,
    contacts: body.contacts,
    sentAt: tenant.welcomePacketSentAt?.toISOString() ?? null,
    hasContent: packetHasBody(body),
  };
}

export async function renderWelcomePacketPdfForTenant(tenantId: string): Promise<Buffer | null> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: tenantWelcomePacketSelect,
  });
  if (!tenant || !tenant.location.owner.welcomePacketEnabled) return null;
  return renderWelcomePacketPdfBuffer(toPdfInput(tenant));
}

type SendWelcomePacketResult = {
  ok: boolean;
  error?: string;
  sentAt?: string;
  /** Renter opted out of welcome packet email — not an error for automated cron. */
  skipped?: boolean;
};

/** Email welcome packet PDF to renter and stamp welcomePacketSentAt. */
export async function sendWelcomePacketToTenant(opts: {
  tenantId: string;
  now?: Date;
  /** Owner manual resend surfaces opt-out as an error instead of silent skip. */
  manualResend?: boolean;
}): Promise<SendWelcomePacketResult> {
  const now = opts.now ?? new Date();
  const tenant = await prisma.tenant.findUnique({
    where: { id: opts.tenantId },
    select: tenantWelcomePacketSelect,
  });
  if (!tenant) return { ok: false, error: "Renter not found" };

  const owner = tenant.location.owner;
  if (!owner.welcomePacketEnabled) {
    return { ok: false, error: "Welcome packet is disabled for this workspace" };
  }

  const email = tenant.email?.trim();
  if (!email) return { ok: false, error: "Renter has no email on file" };

  if (!packetHasBody({
    wifi: owner.welcomePacketWifi,
    parking: owner.welcomePacketParking,
    rules: owner.welcomePacketRules,
    contacts: owner.welcomePacketContacts,
  })) {
    return { ok: false, error: "Add WiFi, parking, rules, or contacts in your public page settings first" };
  }

  const salonName = owner.salonName?.trim() || owner.name?.trim() || "Your salon";

  if (tenant.emailNotificationsEnabled === false) {
    if (opts.manualResend) {
      return { ok: false, error: "Renter has email notifications turned off on their profile" };
    }
    return { ok: true, skipped: true };
  }

  if (
    tenant.userId &&
    !(await isNotificationChannelEnabled(tenant.userId, "welcome.packet", "email"))
  ) {
    if (opts.manualResend) {
      return { ok: false, error: "Renter has opted out of welcome packet emails in their notification settings" };
    }
    return { ok: true, skipped: true };
  }

  try {
    const pdf = await renderWelcomePacketPdfBuffer(toPdfInput(tenant));
    const result = await sendTenantWelcomePacketEmail({
      to: email,
      tenantName: tenant.name,
      salonName,
      pdf,
      filename: `Welcome-${asciiFileSlugForWelcomePacket(tenant.name)}.pdf`,
      ownerId: owner.id,
    });
    if (!result.ok) return { ok: false, error: result.error || "Email send failed" };

    await prisma.tenant.update({
      where: { id: tenant.id },
      data: { welcomePacketSentAt: now },
    });
    return { ok: true, sentAt: now.toISOString() };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Send failed" };
  }
}
