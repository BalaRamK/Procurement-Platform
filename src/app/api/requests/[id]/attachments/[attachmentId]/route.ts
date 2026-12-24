import { readFile } from "fs/promises";
import { removeStoredFile } from "@/lib/attachments";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { doaEnabled } from "@/lib/doa/enabled";
import { canAccessTicket } from "@/lib/ticket-access";
import type { TeamName, TicketStatus, UserRole } from "@/types/db";

const PREVIEWABLE = ["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp"];

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; attachmentId: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id: ticketId, attachmentId } = await params;
  const ticket = await queryOne<{ requesterId: string; status: string; teamName: string }>(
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

  const attachment = await queryOne<{
    originalName: string;
    filePath: string;
    mimeType: string | null;
    sizeBytes: string | number;
  }>(
    `SELECT original_name AS "originalName", file_path AS "filePath", mime_type AS "mimeType", size_bytes AS "sizeBytes"
     FROM ticket_attachments WHERE id = $1 AND ticket_id = $2`,
    [attachmentId, ticketId]
  );
  if (!attachment) return NextResponse.json({ error: "Attachment not found" }, { status: 404 });

  const file = await readFile(attachment.filePath);
  // only types that cannot run script are ever shown inline, and the browser may not guess another type
  const inline = doaEnabled() && req.nextUrl.searchParams.get("preview") === "1" && PREVIEWABLE.includes(attachment.mimeType ?? "");
  return new NextResponse(file, {
    headers: {
      "Content-Type": attachment.mimeType || "application/octet-stream",
      "Content-Length": String(attachment.sizeBytes),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${attachment.originalName.replace(/"/g, "")}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; attachmentId: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id: ticketId, attachmentId } = await params;
  const ticket = await queryOne<{ requesterId: string; status: string }>(
    `SELECT requester_id AS "requesterId", status FROM tickets WHERE id = $1`,
    [ticketId]
  );
  if (!ticket) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (ticket.requesterId !== session.user.id || (ticket.status !== "DRAFT" && ticket.status !== "RETURNED_FOR_DETAILS")) {
    return NextResponse.json({ error: "Only the requester can delete draft attachments." }, { status: 403 });
  }

  const attachment = await queryOne<{ filePath: string; originalName: string }>(
    `SELECT file_path AS "filePath", original_name AS "originalName" FROM ticket_attachments WHERE id = $1 AND ticket_id = $2`,
    [attachmentId, ticketId]
  );
  if (!attachment) return NextResponse.json({ error: "Attachment not found" }, { status: 404 });

  await query("DELETE FROM ticket_attachments WHERE id = $1 AND ticket_id = $2", [attachmentId, ticketId]);
  await removeStoredFile(attachment.filePath).catch((error) => {
    console.warn("[attachment delete] file removal failed", error);
  });
  if (doaEnabled()) {
    await query("INSERT INTO approval_logs (ticket_id, user_email, user_id, action, remarks) VALUES ($1,$2,$3,'file_removed',$4)", [
      ticketId, session.user.email, session.user.id, attachment.originalName,
    ]);
  }
  return NextResponse.json({ ok: true });
}
