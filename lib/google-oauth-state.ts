import { SignJWT, jwtVerify } from "jose";
import { normalizeWorkspaceCountry, isAllowedTimeZone } from "@/lib/workspace-locale";

function secretKey() {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET is not set");
  return new TextEncoder().encode(s);
}

type GoogleOAuthIntent = "close_workspace" | "link_tenant_google";

type GoogleOAuthStatePayload = {
  /** Entry context for post-auth error routing */
  source?: "register" | "login";
  /** Safe in-app path after sign-in (e.g. team invite accept). */
  next?: string;
  /** Referral invite code (uppercase), optional */
  ref?: string;
  /** solo | growth | scale */
  plan?: string;
  /** month | year */
  interval?: string;
  /** Workspace market country from register (US | CA). */
  country?: "US" | "CA";
  /** IANA time zone from register; validated against country when present. */
  timeZone?: string;
  /**
   * When true, Google callback redirects into the native app using `appReturnUrl`
   * (custom scheme / Expo dev URL from the client), not web HTML routes.
   */
  native?: boolean;
  /** Deep link the server redirects to after success or error (only when `native`). */
  appReturnUrl?: string;
  /** Re-authenticate logged-in owner and schedule workspace closure (settings). */
  intent?: GoogleOAuthIntent;
  /** Primary owner user id initiating closure (survives OAuth round-trip without session cookie). */
  closeUserId?: string;
  /** Portal user linking Google from Account → Security. */
  linkUserId?: string;
};

function normalizeStateCountry(raw: unknown): "US" | "CA" | undefined {
  return normalizeWorkspaceCountry(raw) ?? undefined;
}

function normalizeStateTimeZone(country: "US" | "CA" | undefined, raw: unknown): string | undefined {
  const tz = typeof raw === "string" ? raw.trim() : "";
  if (!tz) return undefined;
  if (country && !isAllowedTimeZone(country, tz)) return undefined;
  return tz;
}

export async function signGoogleOAuthState(payload: GoogleOAuthStatePayload): Promise<string> {
  const intent =
    payload.intent === "close_workspace" || payload.intent === "link_tenant_google"
      ? payload.intent
      : "";
  const country = normalizeStateCountry(payload.country);
  const timeZone = normalizeStateTimeZone(country, payload.timeZone);
  return new SignJWT({
    source: payload.source === "login" ? "login" : "register",
    next: payload.next?.trim() || "",
    ref: payload.ref || "",
    plan: payload.plan || "growth",
    interval: payload.interval === "year" ? "year" : "month",
    country: country || "",
    timeZone: timeZone || "",
    native: payload.native === true,
    appReturnUrl: payload.appReturnUrl?.trim() || "",
    intent,
    closeUserId: payload.closeUserId?.trim() || "",
    linkUserId: payload.linkUserId?.trim() || "",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(secretKey());
}

export async function verifyGoogleOAuthState(token: string): Promise<GoogleOAuthStatePayload> {
  const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
  const source = payload.source === "login" ? "login" : "register";
  const ref = typeof payload.ref === "string" && payload.ref.trim() ? payload.ref.trim().toUpperCase() : undefined;
  const plan = typeof payload.plan === "string" && payload.plan.trim() ? payload.plan.trim().toLowerCase() : "growth";
  const intervalRaw =
    typeof payload.interval === "string" && payload.interval.trim()
      ? payload.interval.trim().toLowerCase()
      : "month";
  const interval = intervalRaw === "year" || intervalRaw === "yearly" || intervalRaw === "annual" ? "year" : "month";
  const country = normalizeStateCountry(payload.country);
  const timeZone = normalizeStateTimeZone(country, payload.timeZone);
  const native = payload.native === true;
  const appReturnUrl =
    typeof payload.appReturnUrl === "string" && payload.appReturnUrl.trim() ? payload.appReturnUrl.trim() : undefined;
  const intentRaw = typeof payload.intent === "string" ? payload.intent : "";
  const intent: GoogleOAuthIntent | undefined =
    intentRaw === "close_workspace" || intentRaw === "link_tenant_google"
      ? intentRaw
      : undefined;
  const closeUserId =
    typeof payload.closeUserId === "string" && payload.closeUserId.trim()
      ? payload.closeUserId.trim()
      : undefined;
  const linkUserId =
    typeof payload.linkUserId === "string" && payload.linkUserId.trim()
      ? payload.linkUserId.trim()
      : undefined;
  const nextRaw = typeof payload.next === "string" ? payload.next.trim() : "";
  const next = nextRaw || undefined;
  return { source, ref, plan, interval, country, timeZone, native, appReturnUrl, intent, closeUserId, linkUserId, next };
}
