import { doaEnabled } from "@/lib/doa/enabled";
import { notifyComment } from "@/lib/doa/notify";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { logNotification } from "@/lib/notifications";
import { canAccessTicket } from "@/lib/ticket-access";
import { STATUS_LABELS } from "@/lib/constants";
import type { TicketStatus, TeamName, UserRole } from "@/types/db";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id: ticketId } = await params;
  const ticket = await queryOne<{ requesterId: string; status: string; teamName: string }>(
    `SELECT requester_id AS "requesterId", status, team_name AS "teamName" FROM tickets WHERE id = $1`,
    [ticketId]
  );
  if (!ticket) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const roles = session.user.roles ?? [];
  const userTeam = session.user.team ?? null;
  const authorized = await canAccessTicket(
    roles as UserRole[],
    userTeam as TeamName | null,
    ticket as { requesterId: string; status: TicketStatus; teamName: TeamName },
    ticketId,
    session.user.id
  );
  if (!authorized) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const comments = await query<Record<string, unknown>>(
    `SELECT c.id, c.ticket_id AS "ticketId", c.user_id AS "userId", c.body, c.created_at AS "createdAt",
            u.email AS "uEmail", u.name AS "uName"
     FROM comments c
     JOIN users u ON c.user_id = u.id
     WHERE c.ticket_id = $1
     ORDER BY c.created_at ASC`,
    [ticketId]
  );

  const mapped = comments.map((c) => ({
    id: c.id,
    ticketId: c.ticketId,
    userId: c.userId,
    body: c.body,
    createdAt: c.createdAt,
    user: { email: c.uEmail, name: c.uName },
  }));

  return NextResponse.json(mapped);
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id: ticketId } = await params;
  const ticket = await queryOne<{ requesterId: string; status: string; teamName: string; title: string; requestId: string | null }>(
    `SELECT requester_id AS "requesterId", status, team_name AS "teamName", title, request_id AS "requestId" FROM tickets WHERE id = $1`,
    [ticketId]
  );
  if (!ticket) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const roles = session.user.roles ?? [];
  const userTeam = session.user.team ?? null;
  const authorized = await canAccessTicket(
    // being an auditor lets you read, not write
    (roles as UserRole[]).filter((r) => r !== "AUDITOR"),
    userTeam as TeamName | null,
    ticket as { requesterId: string; status: TicketStatus; teamName: TeamName },
    ticketId,
    session.user.id
  );
  if (!authorized) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body =(await req.json()) as { body: string };
  if (!body.body?.trim()) {
    return NextResponse.json({ error: "Comment body required" }, { status: 400 });
  }
  if (body.body.trim().length > 5000) {
    return NextResponse.json({ error: "Comment body must be 5000 characters or fewer" }, { status: 400 });
  }

  const trimmedBody = body.body.trim();
  const rows = await query<Record<string, unknown>>(
    `INSERT INTO comments (ticket_id, user_id, body) VALUES ($1, $2, $3)
     RETURNING id, ticket_id AS "ticketId", user_id AS "userId", body, created_at AS "createdAt"`,
    [ticketId, session.user.id, trimmedBody]
  );
  const comment = rows[0];
  if (!comment) return NextResponse.json({ error: "Insert failed" }, { status: 500 });

  const user = await queryOne<{ email: string; name: string | null }>(
    "SELECT email, name FROM users WHERE id = $1",
    [session.user.id]
  );
  const out = { ...comment, user: user ? { email: user.email, name: user.name } : null };

  const mentionIds = Array.from(trimmedBody.matchAll(/@\[[^\]]*\]\(([a-f0-9-]{36})\)/gi), (m) => m[1]);
  const uniqueIds = Array.from(new Set(mentionIds)).filter((uid) => uid !== session.user.id);
  if (uniqueIds.length > 0) {
    const mentioned = await query<{ id: string; email: string }>(
      "SELECT id, email FROM users WHERE id = ANY($1) AND status = true",
      [uniqueIds]
    );
    const mentionedBy = user?.name || user?.email || session.user.email || "A user";
    const commentText = trimmedBody.replace(
      /@\[[^\]]*\]\([a-f0-9-]{36}\)/gi,
      (match) => match.replace(/^@\[([^\]]*)\].*$/, "@$1")
    );
    for (const u of mentioned) {
      await logNotification({
        ticketId,
        type: "comment_mention",
        recipient: u.email,
        payload: {
          title: ticket.title ?? "",
          ticketTitle: ticket.title ?? "",
          ticketId: ticket.requestId ?? ticketId,
          currentStage: STATUS_LABELS[ticket.status] ?? ticket.status,
          nextStage: STATUS_LABELS[ticket.status] ?? ticket.status,
          mentionedBy,
          actionBy: mentionedBy,
          approverName: mentionedBy,
          commentSnippet: commentText,
          commentText,
        },
        emailTrigger: "comment_mention",
      });
    }
  }

  if (doaEnabled()) {
    const told = uniqueIds.length > 0 ? await query<{ email: string }>("SELECT email FROM users WHERE id = ANY($1)", [uniqueIds]) : [];
    const plain = trimmedBody.replace(/@\[([^\]]*)\]\([a-f0-9-]{36}\)/gi, "@$1");
    await notifyComment(ticketId, session.user.id, plain, told.map((u) => u.email));
  }

  return NextResponse.json(out);
}
