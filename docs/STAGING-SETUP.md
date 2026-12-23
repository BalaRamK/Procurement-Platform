# Test site setup (the "new version" environment) at /v2

A second copy of the app served at **https://proc.qnulabs.com/v2**, with a **copy** of the live data, so the DoA and design work can
be tried without touching live users or live requests. Nothing here changes the live site, and the live address needs no DNS or
load-balancer change (same host name).

Keep these **separate from live**: the folder, the database, the uploads folder, the process and the secret.

## Read this first: why a path needs extra care
The test copy and the live site share one address, so a browser sends the **live** session cookie to `/v2` pages, and any link or request
in the code that forgets the `/v2` prefix would land on the **live** site. The code has these safeguards:
- `apiFetch()` and `withBase()` (in `src/lib/base-path.ts`) add the prefix to every request and link the browser makes.
  `npm run check:base-path` fails if anyone writes a root-relative `fetch("/…")`, `<a href="/…">` or reads `NEXTAUTH_URL` directly. **Run it before every deploy of the test site.**
- The test copy's sign-in cookies have their own names (`v2.…`) and are limited to the `/v2` path, so signing in on `/v2` does not log anyone out of the live site and the live cookie is not used.
- An nginx rule (step 5) refuses any live `/api/…` request that came from a `/v2` page.
- The test site refuses to start against a database whose name does not contain "staging", "new" or "test".
- Email is switched off (or redirected to one test inbox).

## What you need from others
- **Azure:** add the redirect URI `https://proc.qnulabs.com/v2/api/auth/callback/azure-ad` to the app registration (Authentication → Web).
  (Only if you will test the Production Status connection on `/v2`: also `https://proc.qnulabs.com/v2/api/production-status/callback`.)

## 1. Database copy (on the VM)
```bash
# use your real live database name and user; "procurement_new" must contain "new", "staging" or "test"
createdb procurement_new
pg_dump -Fc "<live database url>" | pg_restore -d "<test database url>" --no-owner
```
Check the test copy opens and that you did not run the restore into the live database.

## 2. Code and settings
Open a **new SSH session** (do not reuse one where you loaded the live `.env`; its variables would leak into the test site).
```bash
cd ~ && git clone <your repository url> Procurement-Platform-new
cd Procurement-Platform-new && git checkout doa-new
cp .env.example .env     # then edit .env, see below
npm ci                   # needed before the scripts in step 3
```
`.env` for the test site (what differs from live: new database, new secret, the /v2 address, the test flags):
```
DATABASE_URL="postgresql://…/procurement_new"
BASE_PATH="/v2"                                    # read at build time
APP_URL="https://proc.qnulabs.com/v2"
NEXTAUTH_URL="https://proc.qnulabs.com/v2/api/auth"   # with a base path NextAuth needs the full path
NEXTAUTH_SECRET="<a new random value: openssl rand -base64 32>"
AZURE_AD_TENANT_ID / AZURE_AD_CLIENT_ID / AZURE_AD_CLIENT_SECRET   (same values as live)
HTTPS_PROXY / HTTP_PROXY                                           (same as live; Azure sign-in needs it)
APP_ENV="staging"
EMAIL_MODE="log"                      # nothing is sent. Or: EMAIL_MODE="redirect" and EMAIL_REDIRECT_TO="your test inbox"
ATTACHMENT_UPLOAD_DIR="/home/admin_/uploads-new"
```
Do **not** copy the cron secrets (`ZOHO_SYNC_CRON_SECRET`, `PRODUCTION_STATUS_CRON_SECRET`, `CRON_SECRET`) and do **not** add cron lines for the test site.

## 3. Prepare the copied data
```bash
npx tsx scripts/prepare-staging-db.ts --allow you@qnulabs.com,tester2@qnulabs.com            # preview
npx tsx scripts/prepare-staging-db.ts --allow you@qnulabs.com,tester2@qnulabs.com --apply
```
Only the testers you list can sign in. The copy's saved mail settings and Microsoft connection are removed.
Old attachments are not copied: if testers must open them, copy the live uploads folder into `/home/admin_/uploads-new`.

## 3b. Test sign-in with fake personas (optional, recommended)
Real Microsoft accounts only let you sign in as yourself. To try every step of an approval chain (CEO, CFO, Head Innovation, FC...),
the test site can offer a **Test sign-in** with fake personas such as `ceo@doa.test` and `cfo@doa.test`.

```bash
npm run db:migrate-doa-foundation                       # the DoA tables (once)
npm run db:migrate-doa-requests                         # approval steps and ticket columns (once)
npx tsx scripts/seed-test-personas.ts                   # preview the personas
npx tsx scripts/seed-test-personas.ts --apply           # create them (they also become the approver-position holders)
```
Add to the test site's `.env`, then restart it:
```
TEST_LOGIN_ENABLED="true"
TEST_LOGIN_PASSWORD="<a long random value: openssl rand -base64 18>"
```
How it is kept safe:
- It exists only when `APP_ENV=staging`, `TEST_LOGIN_ENABLED=true` and the password is 12+ characters. On the live site it is not even registered.
- It works only for addresses in the test domain (`doa.test`, which cannot be a real mailbox), so it can never sign in as a real person.
- Five wrong passwords lock that persona for 10 minutes.
- Give the password to testers directly (not in chat or the repository). To switch the feature off, set `TEST_LOGIN_ENABLED="false"` and restart.
Testers choose the persona and enter the password on the sign-in page, under "Test site only". Real testers can still use Microsoft.

## 3c. Switch on the new approval route
Add `DOA_ENABLED="true"` to the test site's `.env` **before building** (it is baked in at build time, like `BASE_PATH`).
Rebuild after changing it, and re-run `npm run db:migrate-doa-requests` after pulling new code. Never set it on the live site.

## 4. Build and run
```bash
npm ci && npm run check:base-path && npm run build      # BASE_PATH comes from .env
pm2 start node_modules/next/dist/bin/next --name procurement-new -- start -p 3002   # not "npm start": it is fixed to port 3001, which the live site uses
pm2 env <id of procurement-new> | grep -E "APP_ENV|NEXTAUTH_URL|DATABASE_URL" | sed -E 's#//[^@/]*@#//***@#'
```
The last line must show `APP_ENV: staging`, the `/v2` address and the **test** database. If it shows the live database, stop it at once (`pm2 delete procurement-new`).

## 5. nginx
Inside the **existing** `server` block for `proc.qnulabs.com`, add this **before** the live `location /`:
```
# The /v2 test site. No trailing slash on proxy_pass: the /v2 prefix must reach the app.
location /v2/ {
    proxy_pass http://127.0.0.1:3002;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
location = /v2 { return 301 /v2/; }
```
And, **inside the live `location /`**, add this guard at the top (it refuses live API calls made from a `/v2` page):
```
set $v2_guard "";
if ($request_uri ~ "^/api/")                                   { set $v2_guard "A"; }
if ($http_referer ~* "^https?://[^/]+/v2(/|$)")                 { set $v2_guard "${v2_guard}R"; }
if ($v2_guard = "AR")                                           { return 403; }
```
Then `sudo nginx -t && sudo systemctl reload nginx`. (The upload size limit set earlier applies to all sites.)

## 6. Check it
1. `https://proc.qnulabs.com/v2` shows the orange **TEST SITE** strip on every page, including sign-in; the live address does not.
2. A listed tester can sign in; anyone else cannot.
3. After signing in on `/v2`, open the live site in the same browser: still signed in there, nothing changed. Sign out on `/v2`: the live session stays.
4. In the browser's developer tools (Application → Cookies) the `/v2` session cookie is named `v2.next-auth.session-token` with path `/v2`.
5. In the Network tab, every request while using `/v2` goes to `/v2/api/…`, none to `/api/…`.
6. Create and submit a request. `pm2 logs procurement-new` shows `[Email safe mode: not sent]` and no real email arrives.
7. The live site has no new request.

## Updating the test site
```bash
cd ~/Procurement-Platform-new && git pull && npm ci && npm run check:base-path && npm run build && pm2 restart procurement-new --update-env
```
Hot fixes made on `main` for the live site are merged into `doa-new` so the two do not drift.

## Moving to a subdomain later
Set `BASE_PATH=""`, `APP_URL="https://proc-new.qnulabs.com"`, `NEXTAUTH_URL="https://proc-new.qnulabs.com/api/auth"`, rebuild, add DNS and a
separate nginx server block, and register the new redirect URI in Azure. No code change is needed.

## Taking it down
`pm2 delete procurement-new`, remove the two nginx blocks (the `/v2` location and the guard), then drop the test database and the uploads folder.

## Why a separate branch (`doa-new`)
The redesign changes shared styles and layouts, which would affect the live site if mixed into `main`. The new work lives on `doa-new`
until you decide to go live; only then is it merged, and the DoA is switched on per request (old requests finish on the old route).
