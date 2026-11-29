import { prisma } from "@/lib/prisma";
import { canUseWaitlist } from "@/lib/plans";
import {
  buildPublicLocationLines,
  locationMapQuery,
} from "@/lib/location-display";

/** Tokens are `randomBytes(24).toString("base64url")` (32 chars) — reject garbage before hitting the DB. */
const WAITLIST_TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;

export function isValidWaitlistPublicTokenFormat(token: string): boolean {
  const t = String(token || "").trim();
  return WAITLIST_TOKEN_RE.test(t);
}

type PublicWaitlistOwnerPreview = {
  id: string;
  salonName: string | null;
  name: string | null;
  selectedPlan: string;
  workspaceStanding: string;
  defaultMapLocationId: string | null;
  publicPageEnabled: boolean;
  publicPageSlug: string | null;
};

type PublicWaitlistLocationDto = {
  /** Primary line (usually location name). */
  title: string;
  /** Address lines for display (no raw PII beyond what the salon already published). */
  lines: string[];
  /** Geocoding / embed query. */
  mapQuery: string;
  mapsUrl: string;
  phone: string | null;
};

export async function findSalonOwnerByWaitlistToken(token: string): Promise<PublicWaitlistOwnerPreview | null> {
  const t = String(token || "").trim();
  if (!isValidWaitlistPublicTokenFormat(t)) return null;
  return prisma.salonOwner.findFirst({
    where: { waitlistPublicToken: t },
    select: {
      id: true,
      salonName: true,
      name: true,
      selectedPlan: true,
      workspaceStanding: true,
      defaultMapLocationId: true,
      publicPageEnabled: true,
      publicPageSlug: true,
    },
  });
}

/** Pick default map location, else first location; build a map query + friendly lines. */
export async function getPublicWaitlistLocation(
  ownerId: string,
  defaultMapLocationId: string | null,
): Promise<PublicWaitlistLocationDto | null> {
  let loc =
    defaultMapLocationId != null
      ? await prisma.location.findFirst({
          where: { id: defaultMapLocationId, ownerId },
          select: { name: true, address: true, city: true, state: true, zipCode: true, phone: true },
        })
      : null;

  if (!loc) {
    loc = await prisma.location.findFirst({
      where: { ownerId },
      orderBy: { createdAt: "asc" },
      select: { name: true, address: true, city: true, state: true, zipCode: true, phone: true },
    });
  }

  if (!loc) return null;

  const name = String(loc.name || "").trim();
  if (!name) return null;

  const lines = buildPublicLocationLines(loc);
  const mapQuery = locationMapQuery(loc, name);

  return {
    title: name,
    lines: lines.length ? lines : [name],
    mapQuery,
    mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`,
    phone: loc.phone?.trim() || null,
  };
}

export function publicWaitlistJoinAllowed(owner: {
  selectedPlan: string;
  workspaceStanding: string;
}): { ok: true } | { ok: false; reason: string } {
  if (owner.workspaceStanding === "SUSPENDED") {
    return { ok: false, reason: "This salon waitlist is paused right now." };
  }
  if (owner.workspaceStanding === "PAYMENT_REQUIRED") {
    return { ok: false, reason: "This waitlist link is not accepting new sign-ups right now." };
  }
  if (!canUseWaitlist(owner.selectedPlan)) {
    return { ok: false, reason: "This waitlist link is not active." };
  }
  return { ok: true };
}

export function displaySalonLabel(owner: { salonName: string | null; name: string | null }): string {
  const s = owner.salonName?.trim();
  if (s) return s;
  const n = owner.name?.trim();
  if (n) return n;
  return "Salon";
}

const MAX = {
  name: 120,
  email: 320,
  phone: 40,
  notes: 2000,
  suitePreference: 200,
} as const;

const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function stripControl(s: string): string {
  return s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
}

export function sanitizePublicWaitlistPayload(body: Record<string, unknown>): {
  name: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  suitePreference: string | null;
  desiredStart: Date | null;
  smsConsent: boolean;
} | { error: string } {
  if (Object.keys(body).length > 24) return { error: "Invalid payload" };

  const name = stripControl(String(body.name ?? "")).slice(0, MAX.name);
  if (!name) return { error: "Name is required" };

  const emailRaw = String(body.email ?? "").trim().slice(0, MAX.email);
  const email: string | null = emailRaw ? emailRaw : null;
  if (email && !EMAIL_OK.test(email)) return { error: "Invalid email" };
  if (email && /[\r\n<>]/.test(email)) return { error: "Invalid email" };

  const phone = stripControl(String(body.phone ?? "")).slice(0, MAX.phone) || null;
  const suitePreference = stripControl(String(body.suitePreference ?? "")).slice(0, MAX.suitePreference) || null;
  const notesUser = stripControl(String(body.notes ?? "")).slice(0, MAX.notes) || null;
  const smsConsent =
    body.smsConsent === true ||
    body.smsConsent === "true" ||
    body.smsConsent === 1 ||
    body.smsConsent === "1";

  let desiredStart: Date | null = null;
  const ds = body.desiredStart;
  if (typeof ds === "string" && ds.trim()) {
    const d = new Date(ds);
    if (!Number.isNaN(d.getTime())) desiredStart = d;
  }

  const notes = notesUser
    ? `[Joined via public waitlist link]\n${notesUser}`
    : "[Joined via public waitlist link]";

  return { name, email, phone, notes, suitePreference, desiredStart, smsConsent: Boolean(smsConsent && phone) };
}
