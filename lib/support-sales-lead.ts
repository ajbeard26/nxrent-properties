/**
 * Public support → owner trial pipeline helpers (client-safe; no DB).
 */

export const SUPPORT_SALES_LEAD_STAGES = [
  "NEW",
  "CONTACTED",
  "TRIAL_INVITED",
  "CALL_BOOKED",
  "WON",
  "LOST",
] as const;

export type SupportSalesLeadStage = (typeof SUPPORT_SALES_LEAD_STAGES)[number];

export const SALES_CALENDAR_URL_KEY = "sales_calendar_url";

export function isSupportSalesLeadStage(value: string | null | undefined): value is SupportSalesLeadStage {
  return Boolean(value && (SUPPORT_SALES_LEAD_STAGES as readonly string[]).includes(value));
}

export function supportSalesLeadStageLabel(stage: SupportSalesLeadStage | null | undefined): string {
  switch (stage) {
    case "NEW":
      return "New lead";
    case "CONTACTED":
      return "Contacted";
    case "TRIAL_INVITED":
      return "Trial invited";
    case "CALL_BOOKED":
      return "Call booked";
    case "WON":
      return "Won (signed up)";
    case "LOST":
      return "Lost / not a fit";
    default:
      return "Not a sales lead";
  }
}

/** Absolute register URL with support_inbound attribution + optional email prefill. */
export function buildSupportInboundTrialUrl(opts: {
  appOrigin: string;
  email?: string | null;
  ticketNumber?: string | null;
  firstName?: string | null;
}): string {
  const origin = opts.appOrigin.replace(/\/$/, "") || "https://nxrent.com";
  const params = new URLSearchParams({
    utm_source: "support_inbound",
    utm_medium: "ticket",
  });
  const campaign = (opts.ticketNumber || "").trim();
  if (campaign) params.set("utm_campaign", campaign);
  const email = (opts.email || "").trim().toLowerCase();
  if (email) params.set("email", email);
  return `${origin}/register?${params.toString()}`;
}

export function normalizeSalesCalendarUrl(raw: string | null | undefined): string | null {
  const value = (raw || "").trim();
  if (!value) return null;
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** Where a saved meeting / booking URL points (Cal.com, Microsoft Bookings, Teams, etc.). */
export type MeetingBookingProvider =
  | "cal"
  | "microsoft_bookings"
  | "teams"
  | "outlook"
  | "other";

export function detectMeetingBookingProvider(
  url: string | null | undefined,
): MeetingBookingProvider | null {
  const normalized = normalizeSalesCalendarUrl(url);
  if (!normalized) return null;
  try {
    const host = new URL(normalized).hostname.toLowerCase();
    const path = new URL(normalized).pathname.toLowerCase();
    if (host === "cal.com" || host.endsWith(".cal.com") || host === "cal.eu" || host.endsWith(".cal.eu")) {
      return "cal";
    }
    if (
      host.includes("bookings.microsoft.com") ||
      host.includes("bookwithme") ||
      (host.includes("outlook.") && (path.includes("/book") || path.includes("/owa/calendar")))
    ) {
      return "microsoft_bookings";
    }
    if (host.includes("teams.microsoft.com") || host.includes("teams.live.com")) {
      return "teams";
    }
    if (host.includes("outlook.office") || host.includes("office365.com") || host.includes("office.com")) {
      return "outlook";
    }
    return "other";
  } catch {
    return null;
  }
}

export function meetingBookingProviderLabel(provider: MeetingBookingProvider | null): string {
  switch (provider) {
    case "cal":
      return "Cal.com";
    case "microsoft_bookings":
      return "Microsoft Bookings";
    case "teams":
      return "Microsoft Teams";
    case "outlook":
      return "Outlook calendar";
    case "other":
      return "Booking link";
    default:
      return "No link saved";
  }
}

/** Bookings pages that are reasonable to open / optionally embed; Teams join links are not. */
export function meetingBookingCanEmbed(provider: MeetingBookingProvider | null): boolean {
  return provider === "cal" || provider === "microsoft_bookings";
}

function bookingPhrase(provider: MeetingBookingProvider | null): string {
  if (provider === "teams") return "Join a Microsoft Teams meeting";
  if (provider === "microsoft_bookings") return "Book a Microsoft Teams / Bookings slot";
  if (provider === "cal") return "Book a short call";
  if (provider === "outlook") return "Pick a time on our calendar";
  return "Book a short call";
}

function firstNameFrom(name: string | null | undefined): string {
  const part = (name || "").trim().split(/\s+/)[0];
  return part || "there";
}

export type SupportSalesReplyKind = "trial_invite" | "canada_cad" | "book_call";

export function buildSupportSalesReply(opts: {
  kind: SupportSalesReplyKind;
  requesterName?: string | null;
  trialUrl: string;
  /** Native NXRENT /book URL (preferred). */
  bookUrl?: string | null;
  /** Legacy external Bookings / Cal / Teams URL. */
  calendarUrl?: string | null;
}): string {
  const name = firstNameFrom(opts.requesterName);
  const book =
    (opts.bookUrl || "").trim() ||
    normalizeSalesCalendarUrl(opts.calendarUrl);
  const provider = opts.bookUrl?.includes("/book")
    ? null
    : detectMeetingBookingProvider(opts.calendarUrl);
  const bookLine = opts.bookUrl?.includes("/book")
    ? "Book a short Teams walkthrough"
    : bookingPhrase(provider);

  if (opts.kind === "canada_cad") {
    return [
      `Hi ${name},`,
      ``,
      `Thanks for considering NXRENT for your Canadian suite building.`,
      ``,
      `Canadian salons can run suite ops on NXRENT (invoicing, autopay, portal, leases, waitlist). Plan pricing is in USD; renter rent can stay in CAD through your Stripe or Square account.`,
      ``,
      `Start a free 7-day owner trial:`,
      opts.trialUrl,
      ``,
      ...(book
        ? [`Prefer a walkthrough first? ${bookLine}:`, book, ``]
        : [`Prefer a walkthrough first? Reply with a few times that work (Eastern) and we’ll send a Teams invite.`, ``]),
      `Happy to answer anything else here.`,
      ``,
      `— NXRENT`,
    ].join("\n");
  }

  if (opts.kind === "book_call") {
    return [
      `Hi ${name},`,
      ``,
      `Thanks for your interest in NXRENT — happy to walk you through suite billing, autopay, and the renter portal.`,
      ``,
      ...(book
        ? [`Pick a time that works (Teams):`, book, ``]
        : [
            `Reply with a few times this week (Eastern) and we’ll send a Microsoft Teams invite.`,
            ``,
          ]),
      `Or start a free 7-day trial anytime:`,
      opts.trialUrl,
      ``,
      `— NXRENT`,
    ].join("\n");
  }

  // trial_invite (default)
  return [
    `Hi ${name},`,
    ``,
    `Thanks for reaching out. The fastest way to see NXRENT is a free **7-day owner trial** — map suites, invite a test renter, try invoicing.`,
    ``,
    opts.trialUrl,
    ``,
    ...(book ? [`Want a guided Teams walkthrough first?`, book, ``] : []),
    `Reply here if you hit any snag.`,
    ``,
    `— NXRENT`,
  ].join("\n");
}

/** Stage to set when applying a reply macro (before/when sending). */
export function salesLeadStageForReplyKind(kind: SupportSalesReplyKind): SupportSalesLeadStage {
  // Actual CALL_BOOKED is set when the prospect books via /book.
  if (kind === "book_call") return "CONTACTED";
  if (kind === "trial_invite" || kind === "canada_cad") return "TRIAL_INVITED";
  return "CONTACTED";
}
