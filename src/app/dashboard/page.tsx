import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { RequesterDashboardEnhanced } from "@/components/dashboard/RequesterDashboardEnhanced";
import { ApproverDashboardEnhanced, type ApprovalHistoryTicket } from "@/components/dashboard/ApproverDashboardEnhanced";
import { ProductionDashboardEnhanced } from "@/components/dashboard/ProductionDashboardEnhanced";
import { query } from "@/lib/db";
import type { Ticket, User } from "@/types/db";
import { getPrimaryRole } from "@/types/db";
import { doaEnabled } from "@/lib/doa/enabled";
import { Suspense } from "react";
import { Loading } from "@/components/doa/Loading";
import { RequestsView, type RequestsParams } from "@/components/requests/RequestsView";

const TICKET_JOIN_REQ = `SELECT t.id, t.request_id AS "requestId", t.title, t.description, t.requester_name AS "requesterName",
  t.department, t.component_description AS "componentDescription", t.item_name AS "itemName", t.team_name AS "teamName", t.priority, t.status,
  t.rejection_remarks AS "rejectionRemarks", t.requester_id AS "requesterId", t.created_at AS "createdAt", t.updated_at AS "updatedAt",
  u.id AS "rId", u.email AS "rEmail", u.name AS "rName"
  FROM tickets t LEFT JOIN users u ON t.requester_id = u.id`;

function mapWithRequester(row: Record<string, unknown>) {
  const { rId, rEmail, rName, ...ticket } = row;
  return { ...ticket, requester: rId != null ? { id: rId, email: rEmail, name: rName } : null };
}

function searchClauseTicketsOnly(q: string | undefined): { sql: string; param: string } | null {
  const trimmed = q?.trim();
  if (!trimmed) return null;
  const param = `%${trimmed}%`;
  return {
    sql: ` AND (title ILIKE $q OR request_id ILIKE $q OR requester_name ILIKE $q)`,
    param,
  };
}

function searchClause(q: string | undefined): { param: string } | null {
  const trimmed = q?.trim();
  if (!trimmed) return null;
  return { param: `%${trimmed}%` };
}

async function getApprovalHistory(userId: string) {
  const rows = await query<Record<string, unknown>>(
    `SELECT t.id, t.request_id AS "requestId", t.title, t.description, t.requester_name AS "requesterName",
      t.department, t.component_description AS "componentDescription", t.item_name AS "itemName",
      t.team_name AS "teamName", t.priority, t.status, t.rejection_remarks AS "rejectionRemarks",
      t.requester_id AS "requesterId", t.created_at AS "createdAt", t.updated_at AS "updatedAt",
      a.action AS "approvalAction", a.remarks AS "approvalRemarks", a.created_at AS "approvalAt",
      u.id AS "rId", u.email AS "rEmail", u.name AS "rName"
     FROM approval_logs a
     JOIN tickets t ON t.id = a.ticket_id
     LEFT JOIN users u ON t.requester_id = u.id
     WHERE a.user_id = $1 AND a.action IN ('approved', 'rejected')
     ORDER BY a.created_at DESC
     LIMIT 50`,
    [userId]
  );
  return rows.map(mapWithRequester) as unknown as ApprovalHistoryTicket[];
}

export default async function DashboardPage({
  searchParams = {},
}: {
  searchParams?: Promise<{ q?: string }> | { q?: string };
}) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return null;
  if (doaEnabled()) {
    const viewer = { id: session.user.id, role: session.user.activeRole ?? getPrimaryRole(session.user.roles), team: session.user.team ?? null };
    const params = (await searchParams) as RequestsParams;
    return (
      <Suspense key={JSON.stringify(params ?? {})} fallback={<Loading />}>
        <RequestsView viewer={viewer} params={params} />
      </Suspense>
    );
  }

  const resolved = searchParams && typeof (searchParams as Promise<unknown>).then === "function"
    ? await (searchParams as Promise<{ q?: string }>)
    : (searchParams as { q?: string }) ?? {};
  const q = resolved.q;
  const role = session.user.activeRole ?? getPrimaryRole(session.user.roles);
  const userTeam = session.user.team ?? null;

  const searchTickets = searchClauseTicketsOnly(q);
  const searchJoin = searchClause(q);

  if (role === "REQUESTER") {
    const where = ["requester_id = $1"];
    const args: (string | undefined)[] = [session.user.id];
    if (searchTickets) {
      where.push("(title ILIKE $2 OR request_id ILIKE $2 OR requester_name ILIKE $2)");
      args.push(searchTickets.param);
    }
    const tickets = await query<Record<string, unknown>>(
      `SELECT id, request_id AS "requestId", title, description, requester_name AS "requesterName", department,
       component_description AS "componentDescription", item_name AS "itemName", team_name AS "teamName", priority, status,
       rejection_remarks AS "rejectionRemarks", requester_id AS "requesterId", created_at AS "createdAt", updated_at AS "updatedAt"
       FROM tickets WHERE ${where.join(" AND ")} ORDER BY created_at DESC`,
      args
    );
    return <RequesterDashboardEnhanced tickets={tickets as (Ticket & { requester?: User })[]} />;
  }

  if (role === "VERTICAL_OWNER" && userTeam) {
    const where = ["t.team_name = $1"];
    const args: (string | undefined)[] = [userTeam];
    if (searchJoin) {
      where.push("(t.title ILIKE $2 OR t.request_id ILIKE $2 OR t.requester_name ILIKE $2 OR u.email ILIKE $2 OR u.name ILIKE $2)");
      args.push(searchJoin.param);
    }
    const rows = await query<Record<string, unknown>>(
      `${TICKET_JOIN_REQ} WHERE ${where.join(" AND ")} ORDER BY t.created_at DESC`,
      args
    );
    return (
      <RequesterDashboardEnhanced
        tickets={rows.map(mapWithRequester) as unknown as (Ticket & { requester: User })[]}
        showAll
        title={`${userTeam} vertical requests`}
        subtitle="Read-only view of all procurement tickets and statuses for your vertical."
      />
    );
  }

  if (role === "FUNCTIONAL_HEAD" && userTeam) {
    const where = ["t.status = 'PENDING_FH_APPROVAL'", "t.team_name = $1"];
    const args: (string | undefined)[] = [userTeam];
    if (searchJoin) {
      where.push("(t.title ILIKE $2 OR t.request_id ILIKE $2 OR t.requester_name ILIKE $2 OR u.email ILIKE $2 OR u.name ILIKE $2)");
      args.push(searchJoin.param);
    }
    const rows = await query<Record<string, unknown>>(
      `${TICKET_JOIN_REQ} WHERE ${where.join(" AND ")} ORDER BY t.updated_at DESC`,
      args
    );
    const history = await getApprovalHistory(session.user.id);
    return <ApproverDashboardEnhanced tickets={rows.map(mapWithRequester) as unknown as (Ticket & { requester: User })[]} historyTickets={history} role={role} teamName={userTeam} />;
  }

  if (role === "L1_APPROVER" && userTeam) {
    const where = ["t.status = 'PENDING_L1_APPROVAL'", "t.team_name = $1"];
    const args: (string | undefined)[] = [userTeam];
    if (userTeam === "ENGINEERING") {
      where.push("(t.l1_manager_id IS NULL OR t.l1_manager_id = $2)");
      args.push(session.user.id);
    }
    if (searchJoin) {
      const searchIndex = args.length + 1;
      where.push(`(t.title ILIKE $${searchIndex} OR t.request_id ILIKE $${searchIndex} OR t.requester_name ILIKE $${searchIndex} OR u.email ILIKE $${searchIndex} OR u.name ILIKE $${searchIndex})`);
      args.push(searchJoin.param);
    }
    const rows = await query<Record<string, unknown>>(
      `${TICKET_JOIN_REQ} WHERE ${where.join(" AND ")} ORDER BY t.updated_at DESC`,
      args
    );
    const history = await getApprovalHistory(session.user.id);
    return <ApproverDashboardEnhanced tickets={rows.map(mapWithRequester) as unknown as (Ticket & { requester: User })[]} historyTickets={history} role={role} teamName={userTeam} />;
  }

  if (role === "CFO") {
    const where = ["t.status = 'PENDING_CFO_APPROVAL'"];
    const args: (string | undefined)[] = [];
    if (searchJoin) {
      where.push("(t.title ILIKE $1 OR t.request_id ILIKE $1 OR t.requester_name ILIKE $1 OR u.email ILIKE $1 OR u.name ILIKE $1)");
      args.push(searchJoin.param);
    }
    const rows = await query<Record<string, unknown>>(
      `${TICKET_JOIN_REQ} WHERE ${where.join(" AND ")} ORDER BY t.updated_at DESC`,
      args
    );
    const history = await getApprovalHistory(session.user.id);
    return <ApproverDashboardEnhanced tickets={rows.map(mapWithRequester) as unknown as (Ticket & { requester: User })[]} historyTickets={history} role={role} />;
  }

  if (role === "FINANCE_APPROVER") {
    const where = ["t.status = 'PENDING_FINANCE_APPROVAL'"];
    const args: (string | undefined)[] = [];
    if (searchJoin) {
      where.push("(t.title ILIKE $1 OR t.request_id ILIKE $1 OR t.requester_name ILIKE $1 OR u.email ILIKE $1 OR u.name ILIKE $1)");
      args.push(searchJoin.param);
    }
    const rows = await query<Record<string, unknown>>(
      `${TICKET_JOIN_REQ} WHERE ${where.join(" AND ")} ORDER BY t.updated_at DESC`,
      args
    );
    const history = await getApprovalHistory(session.user.id);
    return <ApproverDashboardEnhanced tickets={rows.map(mapWithRequester) as unknown as (Ticket & { requester: User })[]} historyTickets={history} role={role} />;
  }

  if (role === "CDO") {
    const where = ["t.status = 'PENDING_CDO_APPROVAL'"];
    const args: (string | undefined)[] = [];
    if (searchJoin) {
      where.push("(t.title ILIKE $1 OR t.request_id ILIKE $1 OR t.requester_name ILIKE $1 OR u.email ILIKE $1 OR u.name ILIKE $1)");
      args.push(searchJoin.param);
    }
    const rows = await query<Record<string, unknown>>(
      `${TICKET_JOIN_REQ} WHERE ${where.join(" AND ")} ORDER BY t.updated_at DESC`,
      args
    );
    const history = await getApprovalHistory(session.user.id);
    return <ApproverDashboardEnhanced tickets={rows.map(mapWithRequester) as unknown as (Ticket & { requester: User })[]} historyTickets={history} role={role} />;
  }

  if (role === "PRODUCTION") {
    const where = [
      "t.status IN ('PENDING_FINANCE_APPROVAL', 'PENDING_CFO_APPROVAL', 'PENDING_CDO_APPROVAL', 'ASSIGNED_TO_PRODUCTION', 'ORDER_PLACED', 'DELIVERED_TO_REQUESTER')",
    ];
    const args: (string | undefined)[] = [];
    if (searchJoin) {
      where.push("(t.title ILIKE $1 OR t.request_id ILIKE $1 OR t.requester_name ILIKE $1 OR u.email ILIKE $1 OR u.name ILIKE $1)");
      args.push(searchJoin.param);
    }
    const rows = await query<Record<string, unknown>>(
      `${TICKET_JOIN_REQ} WHERE ${where.join(" AND ")} ORDER BY t.updated_at DESC`,
      args
    );
    return <ProductionDashboardEnhanced tickets={rows.map(mapWithRequester) as unknown as (Ticket & { requester: User })[]} />;
  }

  if (role === "SUPER_ADMIN") {
    const where: string[] = [];
    const args: (string | undefined)[] = [];
    if (searchJoin) {
      where.push("(t.title ILIKE $1 OR t.request_id ILIKE $1 OR t.requester_name ILIKE $1 OR u.email ILIKE $1 OR u.name ILIKE $1)");
      args.push(searchJoin.param);
    }
    const rows = await query<Record<string, unknown>>(
      `${TICKET_JOIN_REQ} ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY t.created_at DESC`,
      args
    );
    return <RequesterDashboardEnhanced tickets={rows.map(mapWithRequester) as unknown as (Ticket & { requester: User })[]} showAll showNewRequestButton />;
  }

  return (
    <div className="card p-6 text-amber-800 backdrop-blur-md dark:text-amber-200">
      No dashboard configured for your role. Contact an administrator.
    </div>
  );
}
