/**
 * URL helpers for split marketing vs app hosting.
 *
 * - **App-only (e.g. app.nxrent.com for everything):** set both
 *   `NEXT_PUBLIC_APP_URL` and `NEXT_PUBLIC_MARKETPLACE_URL` to `https://app.nxrent.com`
 *   so login/register/pricing links from emails and components resolve on the app host.
 * - **Split:** marketplace = public site, app = logged-in product (current pricing/register links use marketplace).
 */
const DEFAULT_PUBLIC_URL = "https://nxrent.com";
const DEFAULT_DEMO_URL = "https://demo.nxrent.com";

function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  const value = (raw || "").trim();
  if (!value) return fallback;

  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;

  try {
    const url = new URL(withProtocol);
    if (!url.hostname) return fallback;
    return `${url.protocol}//${url.host}`.replace(/\/$/, "");
  } catch {
    return fallback;
  }
}

const appBase = normalizeBaseUrl(process.env.NEXT_PUBLIC_APP_URL, DEFAULT_PUBLIC_URL);
const marketplaceBase = normalizeBaseUrl(process.env.NEXT_PUBLIC_MARKETPLACE_URL, appBase);
const demoBase = normalizeBaseUrl(process.env.NEXT_PUBLIC_DEMO_URL, DEFAULT_DEMO_URL);
const propertiesPortalBase = normalizeBaseUrl(
  process.env.NEXT_PUBLIC_PROPERTIES_PORTAL_URL,
  "https://p.nxrent.com",
);
/** Canonical live site for convert-capable flows (never the demo VPS). */
const productionBase = normalizeBaseUrl(
  process.env.NEXT_PUBLIC_PRODUCTION_URL,
  DEFAULT_PUBLIC_URL,
);

/**
 * Public origin used for Google OAuth (`redirect_uri` + `/api/auth/google/start` links).
 * Defaults to production nxrent.com so Google Cloud only needs that host; override for demo (e.g. demo.nxrent.com).
 */
const googleOAuthPublicBase = normalizeBaseUrl(
  process.env.NEXT_PUBLIC_GOOGLE_OAUTH_APP_ORIGIN,
  DEFAULT_PUBLIC_URL,
);

export function isDemoDeployment() {
  return appBase === demoBase || marketplaceBase === demoBase;
}

/** Canonical public / marketing origin (sitemap, robots, Open Graph). */
export function getMarketplaceBaseUrl(): string {
  return marketplaceBase;
}

export function marketplaceHref(path: string) {
  return `${marketplaceBase}${path}`;
}

export function appHref(path: string) {
  return `${appBase}${path}`;
}

/** Properties product host (p.nxrent.com) — owner portfolio + tenant portal. */
export function getPropertiesPortalBaseUrl(): string {
  return propertiesPortalBase;
}

export function propertiesPortalHref(path: string) {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${propertiesPortalBase}${normalized}`;
}

export function getPropertiesPortalHost(): string {
  try {
    return new URL(propertiesPortalBase).hostname.toLowerCase();
  } catch {
    return "p.nxrent.com";
  }
}

/**
 * Absolute URL on the live product host (nxrent.com).
 * On demo.nxrent.com, marketplaceHref would stay on the demo host — use this for
 * guided sandbox / book-a-call CTAs that must land on production.
 */
export function productionSiteHref(path: string) {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const base =
    isDemoDeployment() || productionBase === demoBase || marketplaceBase === demoBase
      ? DEFAULT_PUBLIC_URL
      : productionBase;
  return `${base}${normalized}`;
}

/** Origin for “Continue with Google” — matches server `resolveGoogleOAuthRedirectUri` when envs align. */
export function googleOAuthAppOrigin() {
  return googleOAuthPublicBase;
}

export function googleOAuthStartHref(query: string) {
  const q = query.startsWith("?") ? query : query ? `?${query}` : "";
  return `${googleOAuthPublicBase}/api/auth/google/start${q}`;
}

function demoHref(path: string) {
  return `${demoBase}${path}`;
}

export function demoStartHref(
  role: "owner" | "tenant",
  opts?: { country?: "US" | "CA" | string | null },
) {
  const params = new URLSearchParams({ role });
  const country = String(opts?.country || "")
    .trim()
    .toUpperCase();
  if (country === "CA") params.set("country", "CA");
  return demoHref(`/api/demo/start?${params.toString()}`);
}

/** Instant live demo preview (Glow Suites) on the demo host — no email gate. */
export function sandboxStartHref(opts?: {
  source?: string | null;
  country?: "US" | "CA" | string | null;
}) {
  const params = new URLSearchParams();
  if (opts?.source) params.set("source", String(opts.source));
  const country = String(opts?.country || "")
    .trim()
    .toUpperCase();
  if (country === "CA") params.set("country", "CA");
  const q = params.toString();
  return demoHref(q ? `/api/sandbox/preview?${q}` : "/api/sandbox/preview");
}

/** Real 7-day trial signup on the live product host. */
export function trialStartHref(opts?: { country?: "US" | "CA" | string | null }) {
  const params = new URLSearchParams();
  const country = String(opts?.country || "")
    .trim()
    .toUpperCase();
  if (country === "CA") params.set("country", "CA");
  const q = params.toString();
  return productionSiteHref(q ? `/register?${q}` : "/register");
}

export function bookDemoHref(opts?: { email?: string; name?: string }) {
  const params = new URLSearchParams();
  if (opts?.email) params.set("email", opts.email);
  if (opts?.name) params.set("name", opts.name);
  const q = params.toString();
  return productionSiteHref(q ? `/book?${q}` : "/book");
}

/** Lowercased hostnames for `Origin` / `Referer` checks on unauthenticated browser POSTs (app, marketplace, demo). */
export function getNxrentTrustedFormHosts(): Set<string> {
  const hosts = new Set<string>();
  for (const base of [appBase, marketplaceBase, demoBase, propertiesPortalBase]) {
    try {
      hosts.add(new URL(base).hostname.toLowerCase());
    } catch {
      /* ignore */
    }
  }
  if (process.env.NODE_ENV !== "production") {
    hosts.add("localhost");
    hosts.add("127.0.0.1");
  }
  return hosts;
}
