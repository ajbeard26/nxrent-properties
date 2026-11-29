const LEAD_SOURCE_VALUES = [
  "DIRECT",
  "WAITLIST_LINK",
  "SALON_PAGE",
  "REFERRAL",
  "GOOGLE",
  "INSTAGRAM",
  "FACEBOOK",
  "TIKTOK",
  "WALK_IN",
  "EVENT",
  "MANUAL",
  "OTHER",
] as const;

export type LeadSource = (typeof LEAD_SOURCE_VALUES)[number];

export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  DIRECT: "Direct",
  WAITLIST_LINK: "Waitlist link",
  SALON_PAGE: "Salon page",
  REFERRAL: "Referral",
  GOOGLE: "Google",
  INSTAGRAM: "Instagram",
  FACEBOOK: "Facebook",
  TIKTOK: "TikTok",
  WALK_IN: "Walk-in",
  EVENT: "Event",
  MANUAL: "Manual entry",
  OTHER: "Other",
};

type AttributionInput = {
  leadSource?: unknown;
  leadSourceDetail?: unknown;
  landingUrl?: unknown;
  referrer?: unknown;
  utmSource?: unknown;
  utmMedium?: unknown;
  utmCampaign?: unknown;
};

function clean(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return normalized ? normalized.slice(0, max) : null;
}

function sourceFromText(value: string | null): LeadSource | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (normalized.includes("instagram") || normalized === "ig") return "INSTAGRAM";
  if (normalized.includes("facebook") || normalized === "fb") return "FACEBOOK";
  if (normalized.includes("google")) return "GOOGLE";
  if (normalized.includes("tiktok")) return "TIKTOK";
  if (normalized.includes("referr")) return "REFERRAL";
  if (normalized.includes("walk")) return "WALK_IN";
  if (normalized.includes("event")) return "EVENT";
  const exact = normalized.toUpperCase() as LeadSource;
  return LEAD_SOURCE_VALUES.includes(exact) ? exact : null;
}

function sourceFromReferrer(value: string | null): LeadSource | null {
  if (!value) return null;
  try {
    return sourceFromText(new URL(value).hostname);
  } catch {
    return sourceFromText(value);
  }
}

export function sanitizeLeadAttribution(
  input: AttributionInput,
  fallback: LeadSource,
  requestReferrer?: string | null,
) {
  const utmSource = clean(input.utmSource, 100);
  const utmMedium = clean(input.utmMedium, 100);
  const utmCampaign = clean(input.utmCampaign, 160);
  const referrer = clean(input.referrer, 500) ?? clean(requestReferrer, 500);
  const explicit = sourceFromText(clean(input.leadSource, 32));
  const source = sourceFromText(utmSource) ?? explicit ?? sourceFromReferrer(referrer) ?? fallback;
  const detail = clean(input.leadSourceDetail, 160) ?? utmSource ?? sourceFromReferrer(referrer);

  return {
    leadSource: source,
    leadSourceDetail: detail,
    leadSourceUrl: clean(input.landingUrl, 500) ?? referrer,
    utmSource,
    utmMedium,
    utmCampaign,
  };
}

export function browserLeadAttribution(searchParams: URLSearchParams) {
  return {
    utmSource: searchParams.get("utm_source"),
    utmMedium: searchParams.get("utm_medium"),
    utmCampaign: searchParams.get("utm_campaign"),
    referrer: typeof document === "undefined" ? null : document.referrer,
    landingUrl: typeof window === "undefined" ? null : window.location.href,
  };
}
