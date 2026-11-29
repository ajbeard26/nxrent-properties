# NXRENT Properties (`p.nxrent.com`)

Dedicated **nxrent-properties** app with its **own Postgres** (`p_nxrent_com_next_db`). Not shared with salon NXRENT.

| | |
|---|---|
| Local folder | `C:\websites\p.nxrent` |
| VPS folder | `/var/www/p-nxrent-com` |
| Host | `https://p.nxrent.com` |
| PM2 | `nxrent-p` |
| Database | `p_nxrent_com_next_db` |

## `.env` on this deploy only

```bash
NEXT_PUBLIC_APP_URL=https://p.nxrent.com
NEXT_PUBLIC_PROPERTIES_PORTAL_URL=https://p.nxrent.com
NEXT_PUBLIC_PROPERTIES_PORTAL_HOST=p.nxrent.com
DATABASE_URL=postgresql://p_nxrent_com_next_user:…@localhost:5432/p_nxrent_com_next_db?schema=public
# URL-encode special chars in the password (e.g. ! → %21)
ADMIN_EMAIL=admin@nxrent.com
ADMIN_BOOTSTRAP_PASSWORD=…   # min 10 chars; seeds Properties owner (not platform ADMIN)
```

Bootstrap account: `npx prisma db seed` creates an **OWNER** with `propertiesModuleEnabled` (platform admins cannot sign in on p.nxrent.com).

## Sync / deploy

```bash
cd /var/www/p-nxrent-com   # or C:\websites\p.nxrent locally
git fetch origin
git reset --hard origin/main
npm ci
npx prisma db push
pm2 stop nxrent-p
bash scripts/vps-build.sh
pm2 restart nxrent-p
```

Point nginx for `p.nxrent.com` at this Node/PM2 process. Proxy host detection serves Properties only on this hostname.
