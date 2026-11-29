# Push this repo to GitHub

1. Create a new empty repo on GitHub named `nxrent-properties` (no README).
2. Then run:

```bash
cd /var/www/p-nxrent-com   # or C:\websites\p.nxrent
git remote add origin https://github.com/ajbeard26/nxrent-properties.git
git push -u origin main
```

Use the dedicated Properties database (`p_nxrent_com_next_db`), not production salon Postgres.

After first deploy on the VPS:

```bash
cd /var/www/p-nxrent-com
# set DATABASE_URL in .env to p_nxrent_com_next_* credentials
npx prisma db push
npx prisma db seed
pm2 restart nxrent-p
```

To remove leftover Properties rows from the **main** salon DB:

```bash
cd /var/www/p-nxrent-com
DATABASE_URL='postgresql://…/nxrent_next_db?schema=public' npx tsx scripts/purge-properties-from-main-db.ts --apply
```
