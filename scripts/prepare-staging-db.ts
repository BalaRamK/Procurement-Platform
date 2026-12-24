/**
 * Prepare a COPY of the live database for the test site. Run once, right after restoring the copy.
 * Dry run by default; nothing changes without --apply.
 *
 * What it does:
 *  - disables every user except the testers you name (so nobody else can sign in to the test site);
 *  - makes sure the testers are enabled;
 *  - blanks the saved mail settings (SMTP host, user, password, proxy), so the copy cannot send real email;
 *  - removes the saved Microsoft connection used by the Production Status sync;
 *  - points attachment records at this site's own upload folder, so it can never remove a live file.
 *    Copy the files there yourself (see docs/STAGING-SETUP.md).
 *
 * Safety: refuses to run unless APP_ENV=staging and the database name contains "staging", "new" or "test".
 *
 * Usage (on the VM, from the TEST SITE's folder, which has its own .env):
 *   npx tsx scripts/prepare-staging-db.ts --allow bala.k@qnulabs.com,other@qnulabs.com
 *   npx tsx scripts/prepare-staging-db.ts --allow bala.k@qnulabs.com,other@qnulabs.com --apply
 *   add --keep-smtp to leave the mail settings in place (only if EMAIL_MODE=redirect should send to a test inbox)
 */
import { config } from "dotenv";
import { Pool } from "pg";
import { join } from "path";

config({ path: ".env" });
config({ path: ".env.local" });

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  if (process.env.APP_ENV?.trim().toLowerCase() !== "staging") {
    console.error('Refusing to run: APP_ENV is not "staging" in this environment.');
    process.exit(1);
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("DATABASE_URL is not set.");
    process.exit(1);
  }
  const allow = (arg("allow") ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.includes("@"));
  if (allow.length === 0) {
    console.error("Name the testers who may sign in: --allow a@company.com,b@company.com");
    process.exit(1);
  }
  const apply = process.argv.includes("--apply");
  const keepSmtp = process.argv.includes("--keep-smtp");

  const pool = new Pool({ connectionString });
  try {
    const dbName = (await pool.query<{ name: string }>("SELECT current_database() AS name")).rows[0].name;
    if (!/(staging|new|test)/i.test(dbName)) {
      console.error(`Refusing to run: database "${dbName}" does not look like a test copy (its name must contain staging, new or test).`);
      process.exit(1);
    }

    const totalUsers = Number((await pool.query("SELECT count(*) FROM users")).rows[0].count);
    const toDisable = Number(
      (await pool.query("SELECT count(*) FROM users WHERE status = true AND NOT (lower(email) = ANY($1))", [allow])).rows[0].count
    );
    const found = (await pool.query<{ email: string; status: boolean }>(
      "SELECT lower(email) AS email, status FROM users WHERE lower(email) = ANY($1)",
      [allow]
    )).rows;
    const foundEmails = new Set(found.map((row) => row.email));
    const missing = allow.filter((email) => !foundEmails.has(email));
    const smtpKeys = (await pool.query<{ key: string }>("SELECT key FROM app_settings WHERE key LIKE 'smtp\\_%' AND value IS NOT NULL")).rows;
    const hasMsConnection = (await pool.query("SELECT to_regclass('production_status_auth') AS t")).rows[0].t !== null;

    const uploadDir = (process.env.ATTACHMENT_UPLOAD_DIR || join(process.cwd(), "uploads", "request-attachments")).replace(/\/+$/, "");
    const elsewhere = "left(file_path, length($1) + 1) <> $1 || '/'";
    const toRepoint = Number((await pool.query(`SELECT count(*) FROM ticket_attachments WHERE ${elsewhere}`, [uploadDir])).rows[0].count);

    console.log(`${apply ? "APPLYING" : "DRY RUN"} on database "${dbName}"`);
    console.log(`- users: ${totalUsers} total, ${toDisable} will be disabled, testers found: ${found.length} of ${allow.length}`);
    if (missing.length > 0) console.log(`  not in the database (add them in User access later): ${missing.join(", ")}`);
    console.log(`- mail settings: ${keepSmtp ? "kept" : `${smtpKeys.length} saved value(s) will be blanked`}`);
    console.log(`- Microsoft connection for the Production Status sync: ${hasMsConnection ? "will be removed" : "none present"}`);
    console.log(`- attachment records: ${toRepoint} will be pointed at ${uploadDir}`);

    if (!apply) {
      console.log("Nothing changed. Add --apply to do this.");
      return;
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("UPDATE users SET status = false, updated_at = now() WHERE status = true AND NOT (lower(email) = ANY($1))", [allow]);
      await client.query("UPDATE users SET status = true, updated_at = now() WHERE lower(email) = ANY($1)", [allow]);
      if (!keepSmtp) await client.query("UPDATE app_settings SET value = NULL, updated_at = now() WHERE key LIKE 'smtp\\_%'");
      if (hasMsConnection) await client.query("DELETE FROM production_status_auth");
      // keeps the last two parts of each path: the request's folder and the file
      await client.query(`UPDATE ticket_attachments SET file_path = $1 || '/' || regexp_replace(file_path, '^.*/([^/]+/[^/]+)$', '\\1') WHERE ${elsewhere}`, [uploadDir]);
      await client.query("COMMIT");
      console.log("Done.");
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
