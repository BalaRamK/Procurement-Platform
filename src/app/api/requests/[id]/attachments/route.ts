import { doaEnabled } from "@/lib/doa/enabled";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { canUploadAttachment } from "@/lib/attachment-permissions";
import { query, queryOne } from "@/lib/db";
import { canViewTicket } from "@/lib/tickets";
import { canAccessTicket, isActiveStepAssignee } from "@/lib/ticket-access";
import type { TeamName, TicketStatus, UserRole } from "@/types/db";
import { getPrimaryRole } from "@/types/db";
import { saveTicketAttachment, validateAttachment } from "@/lib/attachments";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id: ticketId } = await params;
  const ticket = await queryOne<{
    requesterId: string;
    requesterEmail: string | null;
    status: TicketStatus;
    teamName: TeamName;
    alternateQuoteState: string | null;
  }>(
    `SELECT t.requester_id AS "requesterId", u.email AS "requesterEmail", t.status, t.team_name AS "teamName",
      t.alternate_quote_state AS "alternateQuoteState"
     FROM tickets t LEFT JOIN users u ON u.id = t.requester_id WHERE t.id = $1`,
    [ticketId]
  );
  if (!ticket) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const roles = session.user.roles ?? [];
  const activeRole = session.user.activeRole ?? getPrimaryRole(roles as UserRole[]);
  const isStepAssignee = await isActiveStepAssignee(ticketId, session.user.id);
  const authorized =
    isStepAssignee ||
    ticket.requesterId === session.user.id ||
    canViewTicket((roles as UserRole[]).filter((r) => r !== "AUDITOR"), session.user.team as TeamName | null, ticket, session.user.id);
  if (!authorized) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const canAttach = isStepAssignee || canUploadAttachment({
    activeRole,
    roles: roles as UserRole[],
    ticket,
    currentUserId: session.user.id,
    sessionEmail: session.user.email,
  });
  if (!canAttach) {
    return NextResponse.json({ error: "Your role cannot add attachments to this request right now." }, { status: 403 });
  }

  const formData = await req.formData();
  const files = formData.getAll("files").filter((value): value is File => value instanceof File);
  if (files.length === 0) return NextResponse.json({ ok: true, attachments: [] });

  // Check every file first so a rejected file gives a clear message and nothing is half-saved.
  for (const file of files) {
    try {
      validateAttachment(file);
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : "Invalid attachment" }, { status: 400 });
    }
  }

  const attachments = [];
  try {
    for (const file of files) {
      const saved = await saveTicketAttachment(ticketId, file);
      const rows = await query<Record<string, unknown>>(
        `INSERT INTO ticket_attachments (ticket_id, original_name, stored_name, file_path, mime_type, size_bytes, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, original_name AS "originalName", mime_type AS "mimeType", size_bytes AS "sizeBytes", created_at AS "createdAt"`,
        [ticketId, file.name, saved.storedName, saved.filePath, file.type || null, saved.sizeBytes, session.user.id]
      );
      attachments.push(rows[0]);
    }
  } catch (e) {
    console.error("[POST /api/requests/:id/attachments]", e);
    return NextResponse.json({ error: "The file could not be saved on the server. Please contact support." }, { status: 500 });
  }

  if (doaEnabled()) {
    await query("INSERT INTO approval_logs (ticket_id, user_email, user_id, action, remarks) VALUES ($1,$2,$3,'file_added',$4)", [
      ticketId, session.user.email, session.user.id, files.map((f) => f.name).join(", "),
    ]);
  }

  return NextResponse.json({ ok: true, attachments });
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id: ticketId } = await params;
  const ticket = await queryOne<{ requesterId: string; status: TicketStatus; teamName: TeamName }>(
    `SELECT requester_id AS "requesterId", status, team_name AS "teamName" FROM tickets WHERE id = $1`,
    [ticketId]
  );
  if (!ticket) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const roles = session.user.roles ?? [];
  const authorized = await canAccessTicket(
    roles as UserRole[],
    session.user.team as TeamName | null,
    ticket as { requesterId: string; status: TicketStatus; teamName: TeamName },
    ticketId,
    session.user.id
  );
  if (!authorized) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const rows = await query(
    `SELECT id, original_name AS "originalName", mime_type AS "mimeType", size_bytes AS "sizeBytes", created_at AS "createdAt"
     FROM ticket_attachments WHERE ticket_id = $1 ORDER BY created_at ASC`,
    [ticketId]
  );
  return NextResponse.json(rows);
}
