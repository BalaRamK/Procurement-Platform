/**
 * Reminds whoever a request has been sitting with. Urgent requests already have their own 48-hour reminder while they are
 * being approved and bought, so they are left to it. Runs hourly; claiming the row first means a reminder goes once.
 */
import { query } from "@/lib/db";
import { notifyReminder } from "./notify";

export const REMIND_AFTER_DAYS = 3;
const RECEIPT_AFTER_DAYS = 2;

export async function sendDueWaitingReminders() {
  try {
    const due = await query<{ id: string }>(
      `UPDATE tickets t SET reminded_at = now()
       WHERE (
           (t.priority <> 'URGENT' AND (t.status::text IN ('PENDING_DOA_APPROVAL','ASSIGNED_TO_PRODUCTION')
              OR (t.status::text = 'ORDER_PLACED' AND t.order_expected_date < current_date)))
           OR t.status::text IN ('RETURNED_FOR_DETAILS','DELIVERED_TO_REQUESTER')
         )
         AND GREATEST(COALESCE(t.reminded_at, 'epoch'), COALESCE((SELECT max(a.created_at) FROM approval_logs a WHERE a.ticket_id = t.id), t.created_at))
             < now() - make_interval(days => CASE WHEN t.status::text = 'DELIVERED_TO_REQUESTER' THEN $2::int ELSE $1::int END)
       RETURNING t.id`,
      [REMIND_AFTER_DAYS, RECEIPT_AFTER_DAYS]
    );
    for (const t of due) await notifyReminder(t.id);
    return due.length;
  } catch (e) {
    console.error("[DoA reminders]", e);
    return 0;
  }
}
