/**
 * Create the fake test personas (CEO, CFO, Head Innovation, ...) on the TEST SITE's database, so testers can sign in as each one
 * with the test password (see src/lib/test-login.ts). Dry run by default; nothing changes without --apply.
 *
 * Safety: refuses to run unless APP_ENV=staging and the database name contains "staging", "new" or "test". It only writes
 * addresses in the test domain (TEST_LOGIN_DOMAIN, default "doa.test"), which cannot be real mailboxes.
 *
 * Usage (from the TEST SITE's folder, after `npm run db:migrate-doa-foundation`):
 *   npx tsx scripts/seed-test-personas.ts            # preview
 *   npx tsx scripts/seed-test-personas.ts --apply
 *   add --keep-holders to leave the existing approver-position holders alone (default: personas become the holders)
 */
import { config } from "dotenv";
import { Pool } from "pg";

config({ path: ".env" });
config({ path: ".env.local" });

type Persona = {
  local: string;
  name: string;
  roles: string[];
  team?: string;
  /** Approver positions (DoA) this persona holds. */
  positions?: string[];
  /** Positions this persona covers as an alternate. */
  alternateFor?: string[];
};

const PERSONAS: Persona[] = [
  // Today's route
  { local: "admin", name: "Test Admin", roles: ["SUPER_ADMIN"] },
  { local: "requester.sales", name: "Test Requester (Sales)", roles: ["REQUESTER"], team: "SALES" },
  { local: "requester.eng", name: "Test Requester (Engineering)", roles: ["REQUESTER"], team: "ENGINEERING" },
  { local: "requester.adv", name: "Test Requester (Advanced Procurement)", roles: ["REQUESTER"], team: "ADVANCED_PROCUREMENT" },
  { local: "l1.eng", name: "Test L1 Manager (Engineering)", roles: ["L1_APPROVER"], team: "ENGINEERING" },
  { local: "fh.sales", name: "Test Department Head (Sales)", roles: ["FUNCTIONAL_HEAD"], team: "SALES" },
  { local: "fh.eng", name: "Test Department Head (Engineering)", roles: ["FUNCTIONAL_HEAD"], team: "ENGINEERING" },
  { local: "production", name: "Test Production", roles: ["PRODUCTION"] },
  // Approvers that are both a role today and a position in the DoA
  { local: "finance", name: "Test FC", roles: ["FINANCE_APPROVER"], positions: ["FC"] },
  { local: "cfo", name: "Test CFO", roles: ["CFO"], positions: ["CFO"] },
  { local: "cdo", name: "Test CDO", roles: ["CDO"], positions: ["CDO"] },
  // DoA requesters
  { local: "requester.innovation", name: "Test Requester (Innovation)", roles: ["REQUESTER"], team: "INNOVATION" },
  { local: "requester.bu", name: "Test Requester (BU)", roles: ["REQUESTER"], team: "SALES" },
  // DoA positions
  { local: "spoc", name: "Test Functional SPOC", roles: ["REQUESTER"], positions: ["FUNCTIONAL_SPOC"] },
  { local: "head.innovation", name: "Test Head Innovation", roles: ["REQUESTER"], positions: ["HEAD_INNOVATION"] },
  { local: "cto", name: "Test CTO", roles: ["REQUESTER"], positions: ["CTO"] },
  { local: "egos", name: "Test EGOs", roles: ["REQUESTER"], positions: ["EGOS"] },
  { local: "cpo", name: "Test CPO", roles: ["REQUESTER"], positions: ["CPO"] },
  { local: "bu.spoc", name: "Test BU SPOC", roles: ["REQUESTER"], positions: ["BU_SPOC"] },
  { local: "bu.head", name: "Test BU Head", roles: ["REQUESTER"], positions: ["BU_HEAD"] },
  { local: "purchase.exec", name: "Test Purchase Executive", roles: ["REQUESTER"], positions: ["PURCHASE_EXECUTIVE"] },
  { local: "cmo", name: "Test CMO", roles: ["REQUESTER"], positions: ["CMO"] },
  { local: "admin.manager", name: "Test Admin Manager", roles: ["REQUESTER"], positions: ["ADMIN_MANAGER"] },
  { local: "it.manager", name: "Test IT Manager", roles: ["REQUESTER"], positions: ["IT_MANAGER"] },
  { local: "legal", name: "Test Legal", roles: ["REQUESTER"], positions: ["LEGAL"] },
  { local: "procurement.head", name: "Test Procurement/Production Head", roles: ["REQUESTER"], positions: ["PROCUREMENT_PRODUCTION_HEAD"] },
  { local: "ceo", name: "Test CEO", roles: ["REQUESTER"], positions: ["CEO"] },
  { local: "ceo.backup", name: "Test CEO (alternate)", roles: ["REQUESTER"], alternateFor: ["CEO"] },
  { local: "auditor", name: "Test Auditor", roles: ["AUDITOR"] },
  { local: "board.uploader", name: "Test Board resolution uploader", roles: ["REQUESTER"], positions: ["BOARD_RESOLUTION_UPLOADER"] },
];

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
  const domain = (process.env.TEST_LOGIN_DOMAIN?.trim().toLowerCase() || "doa.test").replace(/^@/, "");
  const apply = process.argv.includes("--apply");
  const keepHolders = process.argv.includes("--keep-holders");

  const pool = new Pool({ connectionString });
  try {
    const dbName = (await pool.query<{ name: string }>("SELECT current_database() AS name")).rows[0].name;
    if (!/(staging|new|test)/i.test(dbName)) {
      console.error(`Refusing to run: database "${dbName}" does not look like a test copy (its name must contain staging, new or test).`);
      process.exit(1);
    }
    const hasDoa = (await pool.query("SELECT to_regclass('doa_position_holders') AS t")).rows[0].t !== null;

    console.log(`${apply ? "APPLYING" : "DRY RUN"} on database "${dbName}": ${PERSONAS.length} test personas at @${domain}`);
    for (const p of PERSONAS) {
      const held = [...(p.positions ?? []), ...(p.alternateFor ?? []).map((x) => `${x} (alternate)`)];
      console.log(`- ${p.local}@${domain}  ${p.name}  [${p.roles.join(", ")}${p.team ? `, ${p.team}` : ""}]${held.length ? "  holds: " + held.join(", ") : ""}`);
    }
    if (!hasDoa) console.log("The DoA tables are not there yet (run npm run db:migrate-doa-foundation), so approver positions will be skipped.");
    if (!apply) {
      console.log("Nothing changed. Add --apply to create these.");
      return;
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const ids: Record<string, string> = {};
      for (const p of PERSONAS) {
        const email = `${p.local}@${domain}`;
        const res = await client.query<{ id: string }>(
          `INSERT INTO users (email, name, roles, team, status)
           VALUES ($1, $2, $3::"UserRole"[], $4::"TeamName", true)
           ON CONFLICT (email, profile_name) DO UPDATE
             SET name = EXCLUDED.name, roles = EXCLUDED.roles, team = EXCLUDED.team, status = true, updated_at = now()
           RETURNING id`,
          [email, p.name, p.roles, p.team ?? null]
        );
        ids[p.local] = res.rows[0].id;
      }

      let holderRows = 0;
      if (hasDoa) {
        const positions: string[] = [];
        for (const p of PERSONAS) for (const code of [...(p.positions ?? []), ...(p.alternateFor ?? [])]) if (positions.indexOf(code) < 0) positions.push(code);
        if (!keepHolders) await client.query("DELETE FROM doa_position_holders WHERE position_code = ANY($1) AND scope_kind IS NULL", [positions]);
        for (const p of PERSONAS) {
          for (const code of p.positions ?? []) {
            await client.query("INSERT INTO doa_position_holders (position_code, user_id, is_alternate) VALUES ($1, $2, false)", [code, ids[p.local]]);
            holderRows++;
          }
          for (const code of p.alternateFor ?? []) {
            await client.query("INSERT INTO doa_position_holders (position_code, user_id, is_alternate) VALUES ($1, $2, true)", [code, ids[p.local]]);
            holderRows++;
          }
        }
      }
      await client.query("COMMIT");
      console.log(`Done: ${PERSONAS.length} personas${hasDoa ? `, ${holderRows} position assignments` : ""}.`);
      console.log("Next: set TEST_LOGIN_ENABLED=true and TEST_LOGIN_PASSWORD in .env, then restart the test site.");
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
