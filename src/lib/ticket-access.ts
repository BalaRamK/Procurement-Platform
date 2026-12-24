import { queryOne } from "@/lib/db";
import { canViewTicket } from "@/lib/tickets";
import { doaEnabled } from "@/lib/doa/enabled";
import type { TeamName, TicketStatus, UserRole } from "@/types/db";

/**
 * True if the user has already acted on the ticket (approval log entry) or was @mentioned in one of its
 * comments. These users keep read-only access even after the ticket has moved past their stage.
 */
export async function hasTicketInvolvement(ticketId: string, userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false;
  const row = await queryOne<{ involved: boolean }>(
    `SELECT (
       EXISTS (SELECT 1 FROM approval_logs WHERE ticket_id = $1 AND user_id = $2)
       OR EXISTS (
         SELECT 1 FROM comments
         WHERE ticket_id = $1 AND position('(' || $2::text || ')' in body) > 0
       )
     ) AS involved`,
    [ticketId, userId]
  );
  if (row?.involved) return true;
  if (!doaEnabled()) return false;
  // Approvers on the DoA route: anyone whose step is waiting now, or who has already acted on one.
  const step = await queryOne<{ involved: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM ticket_approval_steps s JOIN tickets t ON t.id = s.ticket_id
       WHERE s.ticket_id = $1 AND (((s.state = 'ACTIVE' OR t.status::text = 'WITHDRAWN') AND $2::uuid = ANY(s.assignee_ids)) OR s.acted_by = $2::uuid)) AS involved`,
    [ticketId, userId]
  );
  return !!step?.involved;
}

/** True when the person can open a request only because they are an auditor, so they may not add to it. */
export async function isReadOnlyViewer(
  roles: UserRole[] | null | undefined,
  userTeam: TeamName | null,
  ticket: { requesterId: string; status: TicketStatus; teamName: TeamName },
  ticketId: string,
  currentUserId: string
) {
  if (!roles?.includes("AUDITOR")) return false;
  return !(await canAccessTicket(roles.filter((r) => r !== "AUDITOR"), userTeam, ticket, ticketId, currentUserId));
}

/** True while a DoA approval step is waiting on this user (they may attach files, such as the Board resolution). */
export async function isActiveStepAssignee(ticketId: string, userId: string) {
  if (!doaEnabled()) return false;
  const row = await queryOne<{ active: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM ticket_approval_steps WHERE ticket_id = $1 AND state = 'ACTIVE' AND $2::uuid = ANY(assignee_ids)) AS active`,
    [ticketId, userId]
  );
  return !!row?.active;
}

export async function canAccessTicket(
  roles: UserRole[] | null | undefined,
  userTeam: TeamName | null,
  ticket: { id?: string; requesterId: string; status: TicketStatus; teamName: TeamName },
  ticketId: string,
  currentUserId: string | null | undefined
) {
  if (currentUserId && ticket.requesterId === currentUserId) return true;
  if (canViewTicket(roles, userTeam, ticket, currentUserId ?? undefined)) return true;
  // Procurement is told when a request it was working on is withdrawn
  if (doaEnabled() && ticket.status === "WITHDRAWN" && roles?.includes("PRODUCTION")) return true;
  return hasTicketInvolvement(ticketId, currentUserId);
}
