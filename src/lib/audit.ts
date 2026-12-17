import { query } from "@/lib/db";

export type ApprovalAction =
  | "approved"
  | "rejected"
  | "order_placed"
  | "mark_delivered"
  | "confirm_receipt"
  | "reraised"
  | "l1_skipped"
  | "stages_skipped"
  | "request_alternate_quote"
  | "submit_alternate_quote"
  | "cancel_alternate_quote";

export async function logApproval(params: {
  ticketId: string;
  userEmail: string;
  userId?: string | null;
  action: ApprovalAction;
  remarks?: string | null;
}) {
  await query(
    `INSERT INTO approval_logs (ticket_id, user_email, user_id, action, remarks)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      params.ticketId,
      params.userEmail,
      params.userId ?? null,
      params.action,
      params.remarks ?? null,
    ]
  );
}
