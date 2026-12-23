/**
 * Create the DoA settings tables and fill them with the deck's limits, positions, expense heads and rules.
 * Safe to run more than once: it adds what is missing and never overwrites values an admin has changed.
 * Usage: npm run db:migrate-doa-foundation
 */
import { config } from "dotenv";
import { readFileSync } from "fs";
import { join } from "path";
import { Pool } from "pg";
import { seedDoaDefaults } from "../src/lib/doa/seed";

config({ path: ".env" });
config({ path: ".env.local" });

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("DATABASE_URL is not set. Add it to .env or .env.local");
    process.exit(1);
  }

  const pool = new Pool({ connectionString });
  try {
    const sql = readFileSync(join(process.cwd(), "sql", "migrate-doa-foundation.sql"), "utf-8");
    await pool.query(sql);
    await seedDoaDefaults((text, params) => pool.query(text, params));

    const count = async (table: string) => Number((await pool.query(`SELECT count(*) FROM ${table}`)).rows[0].count);
    console.log(
      `DoA tables ready: ${await count("doa_thresholds")} limits, ${await count("doa_positions")} positions, ` +
        `${await count("doa_expense_heads")} expense heads, ${await count("doa_rules")} rules.`
    );
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
