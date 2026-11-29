# NXRENT Properties (`p.nxrent.com`)

Same **nxrent** git repo and **same Postgres** as production — second install, like `demo.nxrent.com`.

| | |
|---|---|
| Local folder | `C:\websites\p.nxrent` |
| VPS folder | `/var/www/p-nxrent-com` |
| Host | `https://p.nxrent.com` |
| PM2 | `nxrent-p` |

## `.env` on this deploy only

```bash
NEXT_PUBLIC_APP_URL=https://p.nxrent.com
NEXT_PUBLIC_PROPERTIES_PORTAL_URL=https://p.nxrent.com
NEXT_PUBLIC_PROPERTIES_PORTAL_HOST=p.nxrent.com
DATABASE_URL=…   # identical to production nxrent
AUTH_SECRET=…    # same as production so sessions/tokens align if needed
```

Do **not** create a separate database.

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
