/**
 * One-time move: requests waiting at L1 approval go to the Department Head instead (default team: SALES).
 * Dry run by default; nothing changes without --apply.
 *
 * Usage (run on the VM, from the project folder):
 *   npx tsx scripts/move-l1-to-dept-head.ts --team SALES              # preview
 *   npx tsx scripts/move-l1-to-dept-head.ts --team SALES --apply      # move them
 *   npx tsx scripts/move-l1-to-dept-head.ts --team SALES --apply --no-email   # move without emailing
 *
 * Each moved request: status -> Pending Department Head, an "l1_skipped" entry in its approval history,
 * an in-app notification, and the "Request submitted to Department Head" email to the Dept Head.
 */
import { config } from "dotenv";
config({ path: ".env" });
config({ path: ".env.local" });
import { query } from "../src/lib/db";
import { getAssigneesForTeam } from "../src/lib/assignees";
import { logApproval } from "../src/lib/audit";
import { sendNotificationEmail } from "../src/lib/email";
import { TEAM_NAMES, type TeamName } from "../src/types/db";

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const team = (arg("team") ?? "SALES").toUpperCase() as TeamName;
  const apply = process.argv.includes("--apply");
  const noEmail = process.argv.includes("--no-email");
  if (!(TEAM_NAMES as readonly string[]).includes(team)) {
    console.error(`Unknown team "${team}". Use one of: ${TEAM_NAMES.join(", ")}`);
    process.exit(1);
  }
  if (apply && !noEmail && process.env.GRAPH_MAIL_SENDER) {
    console.error("GRAPH_MAIL_SENDER is set in this shell, so email would go through Graph. Run: unset GRAPH_MAIL_SENDER");
    process.exit(1);
  }

  const deptHead = (await getAssigneesForTeam(team)).functionalHead;
  if (!deptHead) {
    console.error(`No active Department Head for ${team}; nothing to move to.`);
    process.exit(1);
  }

  const tickets = await query<{ id: string; requestId: string | null; title: string; createdAt: Date }>(
    `SELECT id, request_id, title, created_at FROM tickets
     WHERE status = 'PENDING_L1_APPROVAL' AND team_name = $1 ORDER BY created_at`,
    [team]
  );

  console.log(`${apply ? "MOVING" : "DRY RUN"}: ${tickets.length} ${team} request(s) at L1 -> ${deptHead.name || deptHead.email}`);
  for (const t of tickets) {
    console.log(`- ${t.requestId ?? t.id}  ${t.createdAt.toISOString().slice(0, 10)}  ${t.title}`);
  }
  if (!apply) {
    console.log("Nothing changed. Add --apply to move these.");
    process.exit(0);
  }

  let moved = 0;
  for (const t of tickets) {
    // The status condition guards against a request being approved or rejected while this runs.
    const updated = await query<{ id: string }>(
      `UPDATE tickets SET status = 'PENDING_FH_APPROVAL', updated_at = now()
       WHERE id = $1 AND status = 'PENDING_L1_APPROVAL' RETURNING id`,
      [t.id]
    );
    if (updated.length === 0) {
      console.log(`  skipped ${t.requestId ?? t.id} (status changed meanwhile)`);
      continue;
    }
    await logApproval({
      ticketId: t.id,
      userEmail: "system",
      action: "l1_skipped",
      remarks: "Moved from L1 to Department Head by an administrator (one-time change)",
    });
    const payload = {
      status: "PENDING_FH_APPROVAL",
      title: t.title,
      currentStage: "Pending L1 Approval",
      nextStage: "Pending Department Head Approval",
      approverPosition: "Department Head",
      approverName: `Department Head: ${deptHead.name || deptHead.email}`,
      actionBy: "Administrator (one-time change)",
    };
    await query(`INSERT INTO notifications (ticket_id, type, recipient, payload) VALUES ($1, 'assignment', $2, $3)`, [
      t.id,
      deptHead.email,
      JSON.stringify(payload),
    ]);
    if (!noEmail) {
      // Errors are logged by the app's email code and do not stop the move.
      await sendNotificationEmail("request_submitted_to_fh", deptHead.email, t.id, payload);
    }
    moved++;
    console.log(`  moved ${t.requestId ?? t.id}`);
  }
  console.log(`Done: ${moved} of ${tickets.length} moved.${noEmail ? " No emails sent." : " Look above for any 'SMTP failed' lines."}`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
