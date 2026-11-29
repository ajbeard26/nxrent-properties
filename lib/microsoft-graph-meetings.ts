import "server-only";

import {
  graphConfigFromSettings,
  resolveSalesMeetingSettings,
} from "@/lib/sales-meeting-settings";

export type GraphMeetingConfig = {
  configured: boolean;
  tenantId: string;
  clientId: string;
  clientSecret: string;
  organizer: string;
  missing: string[];
};

type CreatedTeamsMeeting = {
  joinUrl: string;
  meetingId: string;
  eventId?: string | null;
};

export async function getMicrosoftGraphMeetingConfig(): Promise<GraphMeetingConfig> {
  const settings = await resolveSalesMeetingSettings();
  return graphConfigFromSettings(settings);
}

let cachedToken: { key: string; value: string; expiresAt: number } | null = null;

async function getGraphAccessToken(cfg: GraphMeetingConfig): Promise<string> {
  if (!cfg.configured) {
    throw new Error(`Microsoft Graph not configured (missing ${cfg.missing.join(", ")})`);
  }
  const cacheKey = `${cfg.tenantId}:${cfg.clientId}:${cfg.clientSecret.slice(0, 8)}`;
  if (cachedToken && cachedToken.key === cacheKey && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.value;
  }

  const body = new URLSearchParams({
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    scope: "https://graph.microsoft.com/.default",
    grant_type: "client_credentials",
  });

  const res = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(cfg.tenantId)}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    },
  );
  const json = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
    error_description?: string;
  };
  if (!res.ok || !json.access_token) {
    throw new Error(json.error_description || `Graph token failed (${res.status})`);
  }
  cachedToken = {
    key: cacheKey,
    value: json.access_token,
    expiresAt: Date.now() + Math.max(60, Number(json.expires_in) || 3600) * 1000,
  };
  return json.access_token;
}

/** Call after saving new Graph credentials so the next request uses them. */
export function clearMicrosoftGraphTokenCache() {
  cachedToken = null;
}

function organizerPath(organizer: string): string {
  return `/users/${encodeURIComponent(organizer)}`;
}

async function graphFetch<T>(
  path: string,
  cfg: GraphMeetingConfig,
  init?: RequestInit,
): Promise<T> {
  const token = await getGraphAccessToken(cfg);
  const res = await fetch(`https://graph.microsoft.com/v1.0${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    const err = json as { error?: { message?: string } };
    throw new Error(err?.error?.message || `Graph ${path} failed (${res.status})`);
  }
  return json as T;
}

export async function createTeamsOnlineMeeting(opts: {
  subject: string;
  startAt: Date;
  endAt: Date;
  guestEmail: string;
  guestName: string;
  timezone: string;
  organizerOverride?: string | null;
}): Promise<CreatedTeamsMeeting> {
  const cfg = await getMicrosoftGraphMeetingConfig();
  const organizer = (opts.organizerOverride || "").trim() || cfg.organizer;
  if (!cfg.configured || !organizer) {
    throw new Error(
      cfg.configured
        ? "Organizer mailbox is required"
        : `Microsoft Graph not configured (missing ${cfg.missing.join(", ")})`,
    );
  }
  const base = organizerPath(organizer);

  type OnlineMeeting = {
    id?: string;
    joinWebUrl?: string;
  };

  const meeting = await graphFetch<OnlineMeeting>(`${base}/onlineMeetings`, cfg, {
    method: "POST",
    body: JSON.stringify({
      subject: opts.subject,
      startDateTime: opts.startAt.toISOString(),
      endDateTime: opts.endAt.toISOString(),
    }),
  });

  const joinUrl = meeting.joinWebUrl || "";
  if (!joinUrl) {
    throw new Error("Graph online meeting returned no join URL");
  }

  let eventId: string | null = null;
  try {
    type CalendarEvent = { id?: string };
    const event = await graphFetch<CalendarEvent>(`${base}/events`, cfg, {
      method: "POST",
      body: JSON.stringify({
        subject: opts.subject,
        body: {
          contentType: "HTML",
          content: `<p>Your NXRENT walkthrough is booked.</p><p><a href="${joinUrl}">Join Microsoft Teams meeting</a></p>`,
        },
        start: {
          dateTime: opts.startAt.toISOString().replace(/\.\d{3}Z$/, ""),
          timeZone: "UTC",
        },
        end: {
          dateTime: opts.endAt.toISOString().replace(/\.\d{3}Z$/, ""),
          timeZone: "UTC",
        },
        isOnlineMeeting: true,
        onlineMeetingProvider: "teamsForBusiness",
        attendees: [
          {
            emailAddress: { address: opts.guestEmail, name: opts.guestName },
            type: "required",
          },
        ],
        location: { displayName: "Microsoft Teams" },
      }),
    });
    eventId = event.id ?? null;
  } catch {
    /* join URL is enough */
  }

  return {
    joinUrl,
    meetingId: meeting.id || "",
    eventId,
  };
}

export async function createInstantTeamsMeeting(opts: {
  subject: string;
  organizerOverride?: string | null;
}): Promise<CreatedTeamsMeeting> {
  const cfg = await getMicrosoftGraphMeetingConfig();
  const startAt = new Date();
  const endAt = new Date(Date.now() + 60 * 60 * 1000);
  return createTeamsOnlineMeeting({
    subject: opts.subject,
    startAt,
    endAt,
    guestEmail: cfg.organizer || "staff@nxrent.com",
    guestName: "NXRENT",
    timezone: "UTC",
    organizerOverride: opts.organizerOverride,
  });
}
