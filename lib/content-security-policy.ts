/**
 * Single Content-Security-Policy for HTML responses (Next `headers()`).
 * Keeps Stripe Elements / Square Web Payments / maps embeds working across the app.
 *
 * `script-src-elem` is set explicitly: some browsers evaluate it separately from `script-src`,
 * which otherwise blocked `https://js.stripe.com/.../stripe.js` when only `script-src` listed Stripe.
 *
 * Note: this file is imported from `next.config.ts` — use relative imports only (no `@/` alias).
 */

/** Viator Partner API + CDN images (Benefits Center server routes). */
const VIATOR_CSP_HOSTS = [
  "https://api.viator.com",
  "https://api.sandbox.viator.com",
  "https://media.tacdn.com",
] as const;

/** Trip.com affiliate search widget (Benefits Center embed). */
const TRIP_CSP_HOSTS = [
  "https://www.trip.com",
  "https://trip.com",
  "https://pages.trip.com",
  "https://webresource.tripcdn.com",
  "https://static.tripcdn.com",
  "https://pic.tripcdn.com",
] as const;

/** Square Web Payments ACH uses Plaid Link — required in CSP per Square + Plaid docs. */
const PLAID_CSP_HOSTS = [
  "https://cdn.plaid.com",
  "https://plaid.com",
  "https://production.plaid.com",
  "https://sandbox.plaid.com",
] as const;

/** Square Web Payments SDK fonts (ACH/card form rendering). */
const SQUARE_FONT_CSP_HOSTS = [
  "https://square-fonts-production-f.squarecdn.com",
  "https://d1g145x70srn7h.cloudfront.net",
] as const;

export function appContentSecurityPolicy(): string {
  const scriptSources = [
    "'self'",
    "'unsafe-inline'",
    "https://web.squarecdn.com",
    "https://sandbox.web.squarecdn.com",
    "https://js.stripe.com",
    "https://static.cloudflareinsights.com",
    "https://cdn.plaid.com",
    ...TRIP_CSP_HOSTS,
  ].join(" ");

  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'self'",
    ["script-src", scriptSources].join(" "),
    ["script-src-elem", scriptSources].join(" "),
    [
      "connect-src",
      "'self'",
      "https://connect.squareup.com",
      "https://connect.squareupsandbox.com",
      "https://api.squareup.com",
      "https://api.squareupsandbox.com",
      "https://pci-connect.squareup.com",
      "https://pci-connect.squareupsandbox.com",
      "https://web.squarecdn.com",
      "https://sandbox.web.squarecdn.com",
      "https://api.stripe.com",
      "https://js.stripe.com",
      "https://m.stripe.network",
      "https://static.cloudflareinsights.com",
      "https://o160250.ingest.sentry.io",
      ...PLAID_CSP_HOSTS,
      ...VIATOR_CSP_HOSTS,
      ...TRIP_CSP_HOSTS,
      "wss:",
    ].join(" "),
    [
      "frame-src",
      "'self'",
      "https://www.google.com",
      "https://maps.google.com",
      "https://js.stripe.com",
      "https://hooks.stripe.com",
      "https://web.squarecdn.com",
      "https://sandbox.web.squarecdn.com",
      "https://connect.squareup.com",
      "https://connect.squareupsandbox.com",
      "https://cdn.plaid.com",
      ...TRIP_CSP_HOSTS,
    ].join(" "),
    ["img-src", "'self'", "data:", "blob:", "https:"].join(" "),
    ["style-src", "'self'", "'unsafe-inline'", "https:"].join(" "),
    [
      "font-src",
      "'self'",
      "data:",
      "https:",
      ...SQUARE_FONT_CSP_HOSTS,
    ].join(" "),
    [
      "worker-src",
      "'self'",
      "blob:",
      "https://web.squarecdn.com",
      "https://sandbox.web.squarecdn.com",
    ].join(" "),
  ];
  return directives.join("; ");
}
