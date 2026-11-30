# Properties tenant API + portal

NXRENT hosts the Properties product at **https://p.nxrent.com** (owner portfolio + tenant portal). External hosts (e.g. AMLMH) can still call the versioned API with a workspace portal API key. Do **not** put API secrets in the browser. Do **not** deploy or send live tenant emails until From verification and SMTP are confirmed.

## First-party product host (p.nxrent.com)

Set workspace **Properties → Settings**:

- Portal URL: `https://p.nxrent.com`
- Tenant sign-in URL: `https://p.nxrent.com/login` (chooser) or `https://p.nxrent.com/tenant/login`

Optional env:

```bash
NEXT_PUBLIC_PROPERTIES_PORTAL_URL=https://p.nxrent.com
```

Flows on the portal host:

- `/login` — choose tenant vs owner
- `/tenant/login` (or `/p/tenant/login`) — tenant email/password
- `/owner/login` (or `/p/owner/login`) — owner/staff; **only when Properties is enabled** for that workspace
- `/properties` — owner portfolio, units, leases, tickets
- `/accept?invite=…` — tenant set password from invite
- Tenant home (`/p`) — leases + tickets with photos
- Owner is notified (in-app + email) when a tenant opens a ticket

Point DNS for `p.nxrent.com` at the same app deployment; middleware allows only Properties routes on that host.

## Activation (platform admin)

1. Sign in as an NXRENT platform admin.
2. Open **Admin → Clients →** the target workspace owner.
3. Use **Properties module → Enable Properties**.
4. Workspace owners cannot flip this toggle.

## Workspace owner setup

1. Open **https://p.nxrent.com/owner/login** (Properties must already be enabled), then **Admin → Settings → Portal**.
2. Enter portal display name, portal URL, tenant sign-in URL, From address, reply-to (AMLMH or p.nxrent.com).
3. **Save portal**, then **Send test email** (marks From verified when SMTP accepts it; sandbox-friendly in development).
4. Open the **API** tab → **Create key** for the AMLMH server. Copy the secret once.
5. Run **Connection check**.

Example values (AMLMH tenant site):

- Display name: `A&M Landmark Holdings`
- Portal URL: `https://amlmh.com`
- Tenant sign-in URL: `https://amlmh.com/tenant/login`
- From: `notices@amlmh.com`

Or use the **Use p.nxrent.com** helper for first-party portal URLs on this host.

## Auth model

| Layer | Header | Grants |
| --- | --- | --- |
| Portal integration | `Authorization: Bearer nxprop_…` | Workspace-scoped Properties API access only when the module is enabled |
| Tenant session | `X-NXRENT-Tenant-Session: <token>` | Private lease/notice/ledger data for that tenant |

A portal credential alone never returns private tenant records.

All private responses use `Cache-Control: no-store, private`.

## Endpoints (`/api/v1/properties`)

Base URL: `{NEXT_PUBLIC_APP_URL}` (e.g. `https://app.nxrent.com`).

### Invitations (portal credential)

`POST /api/v1/properties/invitations`

```json
{ "action": "create", "tenantId": "…" }
{ "action": "resend", "tenantId": "…" }
{ "action": "revoke", "inviteId": "…" }
```

Create/resend returns a single-use `token` + `expiresAt`.

### Auth

- `POST /api/v1/properties/auth/accept-invite` — `{ "token", "password" }` → `{ tenantId, sessionToken, expiresAt }`
- `POST /api/v1/properties/auth/login` — `{ "email", "password" }` → session
- `POST /api/v1/properties/auth/logout` — portal + tenant session header
- `POST /api/v1/properties/auth/revoke-sessions` — `{ "tenantId" }` (portal credential)

Auth and invitation routes are rate-limited per IP.

### Tenant private data (portal + tenant session)

- `GET /api/v1/properties/me/leases` — lease summaries + balances (includes unit layout fields when set)
- `GET /api/v1/properties/me/portal` — tenant-safe portal branding/contact (`displayName`, `mail`, From/reply-to)
- `GET /api/v1/properties/leases/:leaseId` — lease detail (must be a party on the lease)
- `GET /api/v1/properties/leases/:leaseId/payments` — ledger history
- `GET /api/v1/properties/leases/:leaseId/notices` — published notices for that lease/tenant
- `GET /api/v1/properties/notices/:noticeId` — single published notice if recipient
- `GET /api/v1/properties/leases/:leaseId/tickets` — tickets submitted by this tenant on the lease
- `POST /api/v1/properties/leases/:leaseId/tickets` — submit a ticket (maintenance / lease / payment / noise / other)
- `GET /api/v1/properties/tickets/:ticketId` — ticket detail + reply thread (own tickets only)
- `POST /api/v1/properties/tickets/:ticketId/replies` — tenant reply (blocked when ticket is `CLOSED`)
- `POST /api/v1/properties/tickets/:ticketId/attachments` — multipart `file` photo (JPEG/PNG/WebP, max 8 MB, 8 per ticket)
- `GET /api/v1/properties/tickets/:ticketId/attachments/:attachmentId` — download photo

Every private request re-checks tenant ↔ lease/notice membership in the credential’s workspace.

### Tickets (tenant → property owner)

Tenants create tickets from **p.nxrent.com** (or the v1 API). NXRENT stores them on the lease/property and notifies the owner. Workspace owners manage them under **Properties → [property] → Tickets** (photos included).

`POST /api/v1/properties/leases/:leaseId/tickets`

```json
{
  "subject": "Kitchen faucet leak",
  "body": "Slow drip under the sink since Monday.",
  "category": "MAINTENANCE",
  "priority": "NORMAL"
}
```

Then upload photos: `POST …/tickets/:ticketId/attachments` with `multipart/form-data` field `file`.

`category`: `MAINTENANCE` | `LEASE` | `PAYMENT` | `NOISE` | `OTHER`  
`priority`: `LOW` | `NORMAL` | `HIGH` | `URGENT`  
`status` lifecycle (owner-managed): `OPEN` → `IN_PROGRESS` → `RESOLVED` → `CLOSED`

## AMLMH environment variables

```bash
NXRENT_PROPERTIES_API_BASE=https://app.nxrent.com
NXRENT_PROPERTIES_API_KEY=nxprop_…          # server-only
# Optional: cookie name for the host-only AMLMH browser session
AMLMH_TENANT_SESSION_COOKIE=amlmh_tenant_session
```

## Minimal server-side example (Node)

```js
const BASE = process.env.NXRENT_PROPERTIES_API_BASE;
const API_KEY = process.env.NXRENT_PROPERTIES_API_KEY;

async function nxrent(path, { method = "GET", body, sessionToken } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      "Content-Type": "application/json",
      ...(sessionToken ? { "X-NXRENT-Tenant-Session": sessionToken } : {}),
      "Cache-Control": "no-store",
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const json = await res.json();
  if (!res.ok) throw Object.assign(new Error(json.error || res.statusText), { status: res.status, json });
  return json;
}

// Login at amlmh.com/tenant/login → set host-only HttpOnly cookie with sessionToken
const { sessionToken } = await nxrent("/api/v1/properties/auth/login", {
  method: "POST",
  body: { email, password },
});

// Later requests from AMLMH server using the cookie value
const { leases } = await nxrent("/api/v1/properties/me/leases", { sessionToken });
```

Recommended cookie flags on AMLMH: `HttpOnly; Secure; SameSite=Lax; Path=/; Host-only`.

## Notices / email

Publishing a notice in NXRENT:

1. Saves the notice + authorized recipients.
2. Queues idempotent `PropertyNoticeEmail` rows.
3. Cron `flush-property-notice-emails` (every 5 minutes via payment-recovery script) sends when:
   - Properties is enabled for the workspace
   - From address is verified (or development sandbox)
4. Disabling Properties pauses queued emails; re-enabling does **not** auto-release them (status stays `PAUSED` until re-queued by a future ops action / republish).

## Local sample data

```bash
npx tsx scripts/seed-properties-sample.ts --ownerId=<salonOwnerId>
```

Creates **3057 Main Street, Marlette** with upstairs residential + ground-floor commercial units at $1,500 asking rent. Never run against production.
