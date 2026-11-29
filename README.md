# NXRENT Properties

Dedicated Properties product for **https://p.nxrent.com**.

- Same **Postgres** / owner accounts as the main NXRENT salon app  
- Owner portfolio, units, leases, tickets, notices  
- Lease **agreements** (e-sign)  
- Notifications  

Residents / AMLMH use the Properties **v1 API** + their own tenant site.

## Local

```bash
cd C:\websites\p.nxrent
npm ci
# .env: DATABASE_URL + AUTH_SECRET same as production nxrent
# NEXT_PUBLIC_APP_URL=https://p.nxrent.com
# NEXT_PUBLIC_PROPERTIES_PORTAL_URL=https://p.nxrent.com
npx prisma generate
npm run dev
```

## VPS

App root: **`/var/www/p-nxrent-com`**

```bash
cd /var/www/p-nxrent-com
git fetch origin
git reset --hard origin/main
npm ci
npx prisma db push
pm2 stop nxrent-p
bash scripts/vps-build.sh
pm2 restart nxrent-p
```

## Repo

This is a **separate git repository** from the main salon `nxrent` app. Share the database; do not create a second DB.
