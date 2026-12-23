/**
 * Add the DoA request columns and the approval-steps table. Safe to run more than once; existing tickets are untouched.
 * Run after `npm run db:migrate-doa-foundation`. Usage: npm run db:migrate-doa-requests
 */
import { config } from "dotenv";
import { readFileSync } from "fs";
import { join } from "path";
import { Pool } from "pg";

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
    const sql = readFileSync(join(process.cwd(), "sql", "migrate-doa-requests.sql"), "utf-8");
    // one statement at a time: new enum values cannot be added inside a multi-statement transaction
    for (const statement of sql.replace(/^--.*$/gm, "").split(";")) {
      if (statement.trim()) await pool.query(statement);
    }
    console.log("DoA request tables ready.");
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
