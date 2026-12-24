# Test site setup: https://proc.qnulabs.com/v2

A second copy of the app with a **copy** of the live data, on the same VM and address as the live site. Every command below has the real
values filled in, so each block can be pasted as it is.

| | Live site | Test site |
|---|---|---|
| Address | https://proc.qnulabs.com | https://proc.qnulabs.com/v2 |
| Folder | `/home/admin_/Procurement-Platform` | `/home/admin_/Procurement-Platform-new` |
| Branch | `main` | `doa-new` |
| Database | `procurement` | `procurement_new` |
| Port | 3001 | 3002 |
| PM2 name | `procurement` | `procurement-new` |
| Uploads | `/home/admin_/Procurement-Platform/uploads/request-attachments` | `/home/admin_/uploads-new` |
| Email | sent | not sent, only written to the log |

Done on 23 Dec 2026: the database copy (167 requests in both) and steps 2 to 6, so the test site is running. Step 1 is only needed for Microsoft sign-in.
To get later changes, use **Updating the test site** near the end.

**Never paste the contents of `.env` or the test password into a chat or a ticket.**

## Step 1. Azure: allow sign-in on /v2
Azure Portal → App registrations → the Procurement Platform app → Authentication → Web → Add URI:
```
https://proc.qnulabs.com/v2/api/auth/callback/azure-ad
```
Save. Keep the existing addresses. This can wait: the test personas in step 6 work without it.

## Step 2. Get the latest code
Open a **new SSH session**, so that no live settings carry over, and use it for all the steps.
```bash
cd ~/Procurement-Platform-new && git pull && git log --oneline -1
```

## Step 3. Create the test site's settings
This copies the database address (pointed at the copy) and the three Azure values from the live file, and adds the test settings.
Live mail, Zoho and scheduled-job credentials are left out on purpose.
```bash
cd ~/Procurement-Platform-new && mkdir -p ~/uploads-new && (
umask 077
LIVE=~/Procurement-Platform/.env
grep '^DATABASE_URL=' $LIVE | sed 's#/procurement?#/procurement_new?#' > .env
grep '^AZURE_AD_' $LIVE >> .env
cat >> .env <<EOF
BASE_PATH="/v2"
APP_URL="https://proc.qnulabs.com/v2"
NEXTAUTH_URL="https://proc.qnulabs.com/v2/api/auth"
NEXTAUTH_SECRET="$(openssl rand -base64 32)"
HTTP_PROXY="http://10.160.0.18:3128"
HTTPS_PROXY="http://10.160.0.18:3128"
NO_PROXY="localhost,127.0.0.1,proc.qnulabs.com"
APP_ENV="staging"
EMAIL_MODE="log"
ATTACHMENT_UPLOAD_DIR="/home/admin_/uploads-new"
DOA_ENABLED="true"
TEST_LOGIN_ENABLED="true"
TEST_LOGIN_PASSWORD="$(openssl rand -base64 18)"
EOF
)
cut -d= -f1 .env
grep '^DATABASE_URL' .env | sed -E 's#//.*@#//***@#'
```
Check before going on:
- The list has 17 names, including three that start with `AZURE_AD_`.
- The last line ends in `/procurement_new?schema=public`. If it ends in `/procurement?…`, **stop**: the next step changes data.

## Step 4. Prepare the copied data
Preview first. It must say `database "procurement_new"`.
```bash
npx tsx scripts/prepare-staging-db.ts --allow bala.k@qnulabs.com
```
Then apply it, add the approval tables and create the test personas:
```bash
npx tsx scripts/prepare-staging-db.ts --allow bala.k@qnulabs.com --apply \
  && npm run db:migrate-doa-foundation \
  && npm run db:migrate-doa-requests \
  && npx tsx scripts/seed-test-personas.ts --apply
```
It ends with `Done: 30 personas, 19 position assignments.` Only the people after `--allow` can sign in with Microsoft; to add testers, list them
separated by commas and run the line again **with every tester in it**, then run the personas line again (it turns the personas back on).

Copy the attachments, so that files on older requests open. The step above pointed the test database at this copy:
```bash
cp -a ~/Procurement-Platform/uploads/request-attachments/. ~/uploads-new/
```

## Step 5. Build and start
```bash
npm run check:base-path && npm run build \
  && pm2 start node_modules/next/dist/bin/next --name procurement-new -- start -p 3002 \
  && pm2 save
```
Check it, a few seconds later:
```bash
curl -s -o /dev/null -w 'sign-in page: %{http_code}\n' http://127.0.0.1:3002/v2/auth/signin
echo "personas: $(curl -s http://127.0.0.1:3002/v2/api/test-login/personas | grep -o '@doa.test' | wc -l)"
echo "live settings leaked in: $(pm2 env $(pm2 id procurement-new | tr -dc 0-9) | grep -cE '^(DATABASE_URL|APP_ENV|NEXTAUTH_URL|NEXTAUTH_SECRET)')"
pm2 list
```
Expected: `200`, `29`, `0`, and both `procurement` and `procurement-new` online. If the leak count is not 0, run `pm2 delete procurement-new` and start
again from a new SSH session.

## Step 6. Open it on the web address (nginx)
Write the rules to their own file, then find the live site's config:
```bash
sudo mkdir -p /etc/nginx/snippets
sudo tee /etc/nginx/snippets/procurement-v2.conf > /dev/null <<'EOF'
# The /v2 test site. No path on proxy_pass: the /v2 prefix must reach the app.
location = /v2 {
    proxy_pass http://127.0.0.1:3002;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
}
location ^~ /v2/ {
    proxy_pass http://127.0.0.1:3002;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
    proxy_read_timeout 90s;
}
# Refuse live /api calls that were made from a /v2 page.
set $v2_guard "";
if ($request_uri ~ "^/api/")                    { set $v2_guard "A"; }
if ($http_referer ~* "^https?://[^/]+/v2(/|$)") { set $v2_guard "${v2_guard}R"; }
if ($v2_guard = "AR")                           { return 403; }
EOF
CONF=$(sudo grep -RlE '^\s*server_name\s.*proc\.qnulabs\.com' /etc/nginx/sites-enabled /etc/nginx/conf.d 2>/dev/null | xargs -r readlink -f | sort -u)
echo "file: $CONF"; [ -n "$CONF" ] && sudo grep -HnE '^\s*(server_name|listen|include)' $CONF
```
It must show **one** file with **one** `server_name proc.qnulabs.com` line. If it shows none or several, stop and ask.
Otherwise add the rules to it, keeping a backup in your home folder:
```bash
if [ -f "$CONF" ] && [ "$(sudo grep -cE '^\s*server_name\s.*proc\.qnulabs\.com' "$CONF")" = 1 ] && ! sudo grep -q procurement-v2.conf "$CONF"; then
  sudo cp "$CONF" ~/nginx-proc-backup.conf
  sudo sed -i -E '/^\s*server_name\s.*proc\.qnulabs\.com/a\    include /etc/nginx/snippets/procurement-v2.conf;' "$CONF"
  sudo nginx -t && sudo systemctl reload nginx && echo "NGINX DONE"
else echo "Nothing changed: check the output of the block above"; fi
```
It worked if it ends with `NGINX DONE`. If `nginx -t` reports an error, nothing was reloaded and the live site keeps running. Put the file back: `sudo cp ~/nginx-proc-backup.conf "$CONF"`.

Read the test password on your own screen, then open **https://proc.qnulabs.com/v2**, choose a persona under "Test site only" and sign in:
```bash
grep TEST_LOGIN_PASSWORD ~/Procurement-Platform-new/.env
```

## Step 7. Check it
1. https://proc.qnulabs.com/v2 shows the orange **TEST SITE** strip on every page, including sign-in; https://proc.qnulabs.com does not.
2. Sign in as `requester.innovation@doa.test`, raise a request, then approve it as the persona named in the approval route.
3. `pm2 logs procurement-new` shows `[Email safe mode: not sent]` and no real email arrives.
4. The live site has no new request, and you are still signed in there. Signing out on `/v2` does not sign you out of the live site.
5. After step 1: "Sign in with Microsoft" on `/v2` works for a listed tester and refuses anyone else.
6. In the browser's developer tools, Network tab, every request made on `/v2` goes to `/v2/…`.

Zoho lookups need live Zoho credentials, which are left out, so inventory search on the test site cannot fetch from Zoho. The Production Status sync is not connected either.

## Updating the test site
```bash
cd ~/Procurement-Platform-new && git pull && npm ci && npm run db:migrate-doa-foundation && npm run db:migrate-doa-requests \
  && npm run check:base-path && npm run build && pm2 restart procurement-new
```
After changing `BASE_PATH` or `DOA_ENABLED` in `.env`, build again; for any other setting a restart is enough.

## Taking it down
```bash
pm2 delete procurement-new && pm2 save
```
Then remove the `include /etc/nginx/snippets/procurement-v2.conf;` line and reload nginx, and only after that drop the `procurement_new` database, `~/uploads-new` and `~/Procurement-Platform-new`.

---

## Background

### How the test site is kept apart from the live site
Both share one address, so the browser sends the **live** session cookie to `/v2` pages, and code that forgets the `/v2` prefix would reach the **live** site.
- `apiFetch()` and `withBase()` (`src/lib/base-path.ts`) add the prefix to every request and link. `npm run check:base-path` fails if a page forgets them; run it before every build.
- The test site's sign-in cookies have their own names (`v2.…`) and are limited to `/v2`.
- The nginx rule refuses any live `/api/…` request that comes from a `/v2` page.
- With `APP_ENV=staging` the app refuses to use a database whose name does not contain "staging", "new" or "test", and email defaults to "not sent".
- Do **not** copy the cron secrets (`ZOHO_SYNC_CRON_SECRET`, `PRODUCTION_STATUS_CRON_SECRET`, `CRON_SECRET`) and do not add cron lines for the test site.

### Test personas
Microsoft only lets people sign in as themselves. To try every step of an approval route, the test site also offers fake personas (`ceo@doa.test`, `cfo@doa.test`…).
- The feature exists only when `APP_ENV=staging`, `TEST_LOGIN_ENABLED=true` and the password has 12 or more characters. On the live site it is not registered at all.
- It works only for `@doa.test` addresses, which cannot be real mailboxes.
- Five wrong passwords lock that persona for 10 minutes.
- Give testers the password directly. To switch it off, set `TEST_LOGIN_ENABLED="false"` and restart.

### The new approval route
`DOA_ENABLED="true"` switches on the new approvals and design. It is read when building. Never set it on the live site before go-live.

### Email to one test inbox instead of none
Set `EMAIL_MODE="redirect"` and `EMAIL_REDIRECT_TO="<test inbox>"`. The copy's saved mail settings are blanked in step 4, so enter them again in Admin → Email delivery.

### If the database copy has to be made again
This removes the test database first; the live one is only read. Stop the test site before it, and repeat step 4 after it.
```bash
pm2 stop procurement-new
LIVE=$(grep '^DATABASE_URL' ~/Procurement-Platform/.env | cut -d= -f2- | tr -d '"' | sed 's/?.*//')
NEW="${LIVE%/procurement}/procurement_new"
DBUSER=$(echo "$LIVE" | sed -E 's#.*//([^:/@]+).*#\1#')
sudo -u postgres dropdb procurement_new
sudo -u postgres createdb -O "$DBUSER" procurement_new && pg_dump -Fc "$LIVE" | pg_restore -d "$NEW" --no-owner --exit-on-error && echo COPY DONE
```

### Moving to a subdomain later
Set `BASE_PATH=""`, `APP_URL="https://proc-new.qnulabs.com"`, `NEXTAUTH_URL="https://proc-new.qnulabs.com/api/auth"`, build again, add DNS and a separate nginx
server block, and register the new redirect address in Azure. No code change is needed.

### Why a separate branch
The redesign changes shared styles and layouts, which would affect the live site if mixed into `main`. It stays on `doa-new` until go-live. Fixes made on `main` are
merged into `doa-new` so the two do not drift.
