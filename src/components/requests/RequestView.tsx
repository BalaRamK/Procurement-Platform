import Link from "next/link";
import { notFound } from "next/navigation";
import { query, queryOne } from "@/lib/db";
import { actionText, listTickets, loadExtras, loadRoute, type Route } from "@/lib/doa/views";
import { canWithdraw, REAPPROVAL_MARGIN } from "@/lib/doa/lifecycle";
import { progress } from "@/lib/doa/progress";
import type { SplitFlag } from "@/lib/doa/split";
import { Changes } from "@/components/doa/Changes";
import { DecisionButtons } from "@/components/doa/DecisionButtons";
import { Files } from "@/components/doa/Files";
import { MarkDelivered, Receipt, RecordOrder, RequestMenu } from "@/components/doa/RequestActions";
import { RouteRow } from "@/components/doa/RouteStrip";
import { Icon, longDate, money, words } from "@/components/doa/ui";
import { SplitWarning } from "@/components/inbox/InboxDetail";
import { ItemsTable } from "./ItemsTable";
import { TicketComments } from "./TicketComments";

type Props = {
  ticketId: string; userId: string; isAdmin: boolean; isProduction: boolean; l1Skipped: boolean; canUpload: boolean; canDeleteFiles: boolean; readOnly: boolean;
  facts: [string, string][]; rejection: { by: string | null; stage: string | null; remarks: string } | null; quote: string | null;
  /** Buttons for requests still going through the earlier approval route. */
  actions: React.ReactNode;
};

type More = {
  head: string | null; budget: string | null; legal: boolean; split: SplitFlag | null; createdAt: Date; approved: number | null; amountInr: number | null;
  orderSupplier: string | null; orderNumber: string | null; orderDate: string | null; orderExpectedDate: string | null; orderAmount: number | null;
};

const TONES = {
  amber: "bg-[#FFF3DB] text-[#6B4000]", orange: "bg-[#FFEDE6] text-[#8F2A0C]", blue: "bg-[#E8EEFC] text-[#163C91]",
  green: "bg-[#E1F4E8] text-[#0F4F2B]", red: "bg-[#FEE8E6] text-[#912018]", grey: "bg-white border border-[#DCDFE6] text-[#2B2F3A]",
};

/** One line that answers "where is it, and what happens next?" */
function Banner({ tone, title, text }: { tone: keyof typeof TONES; title: string; text?: string | null }) {
  return (
    <div role="status" className={`flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-lg px-4 py-3.5 ${TONES[tone]}`}>
      <strong className="text-[15.5px]">{title}</strong>
      {text && <span className="text-[13.5px]">{text}</span>}
    </div>
  );
}

const day = (iso: string | null) => (iso ? longDate(`${iso}T12:00:00+05:30`) : "");

export async function RequestView({ ticketId, userId, isAdmin, isProduction, l1Skipped, canUpload, canDeleteFiles, readOnly, facts, rejection, quote, actions }: Props) {
  // access was decided by the page, so this only loads the row
  const [t] = await listTickets({ id: userId, role: "SUPER_ADMIN", team: null }, "$1::uuid IS NOT NULL", { id: ticketId }, undefined, 1);
  if (!t) notFound();
  const [route, extras, more] = await Promise.all([
    loadRoute({ ...t, l1Skipped }, userId),
    loadExtras(ticketId),
    queryOne<More>(
      `SELECT (SELECT label FROM doa_expense_heads h WHERE h.code = t.expense_head) AS head, budget_type AS budget, legal_documents AS legal,
         doa_snapshot->'split' AS split, created_at, estimated_cost::float8 AS approved, amount_inr::float8 AS amount_inr, order_supplier, order_number,
         to_char(order_date, 'YYYY-MM-DD') AS order_date, to_char(order_expected_date, 'YYYY-MM-DD') AS order_expected_date, order_amount::float8 AS order_amount
       FROM tickets t WHERE id = $1`, [ticketId]),
  ]);
  const own = t.requesterId === userId;
  const canEdit = own && t.flow === 2 && (t.status === "DRAFT" || t.status === "RETURNED_FOR_DETAILS");
  const allFacts: [string, string][] = [
    ["Requester", t.requesterName], ["Team", words(t.team)], ["Department or project", t.project], ["Priority", words(t.priority)], ["Need by", t.needBy ?? "Not set"],
    ...(t.flow === 2 ? ([["Expense head", more?.head ?? "Not set"], ["Budget", more?.budget ? words(more.budget) : "Not set"], ["Legal documents", more?.legal ? "Yes" : "No"]] as [string, string][]) : []),
    ...facts,
  ];
  // an administrator may move an undecided step to someone else, but never on their own request
  const reassignable = isAdmin && t.status === "PENDING_DOA_APPROVAL" && !own;
  const [openSteps, people] = reassignable ? await Promise.all([
    query<{ key: string; label: string; holder: string | null }>(
      `SELECT s.step_key AS key, s.label, COALESCE(u.name, u.email) AS holder FROM ticket_approval_steps s LEFT JOIN users u ON u.id = s.assignee_ids[1]
       WHERE s.ticket_id = $1 AND s.state IN ('ACTIVE','WAITING') ORDER BY s.seq`, [ticketId]),
    query<{ id: string; name: string }>("SELECT id, COALESCE(name || ' (' || email || ')', email) AS name FROM users WHERE status = true ORDER BY name NULLS LAST, email"),
  ]) : [[], []];
  const events = extras.activity.map((a) => ({ id: a.id, who: a.who, text: actionText(a.action), remarks: a.remarks, at: new Date(a.at).toISOString() }));
  const buyer = isProduction || isAdmin;

  return (
    <div className="space-y-4">
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-[13px] text-[#566074]"><Link href="/dashboard" className="hover:text-[#050404]">Requests</Link><Icon name="next" size={11} /><span className="font-mono text-xs text-[#050404]">{t.requestId ?? "Draft"}</span></nav>
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
        <div className="min-w-0 space-y-1">
          <h1 className="!text-[24px] sm:!text-[30px]">{t.title}</h1>
          <p className="text-[13.5px] text-[#566074]">
            {t.status === "DRAFT" ? "Started" : "Raised"} {longDate(more?.createdAt)} by {t.requesterName} · {words(t.team)} · <span className="font-semibold text-[#050404]">{money(t.amount, t.currency)}</span>
            {t.flow === 2 && more?.budget ? ` · ${words(more.budget)}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RequestMenu
            ticketId={ticketId}
            canRemind={(own || isAdmin) && ["PENDING_DOA_APPROVAL", "ASSIGNED_TO_PRODUCTION", "ORDER_PLACED"].includes(t.status)}
            canCopy={own && t.status !== "DRAFT"}
            canWithdraw={canWithdraw(t.status, own, isAdmin)}
            canDelete={t.status === "DRAFT" && (own || isAdmin)}
            reassign={openSteps.length > 0 ? { steps: openSteps, people } : null}
          />
        </div>
      </div>

      <WhereItIs status={t.status} days={t.days} route={route} requester={t.requesterName} rejection={rejection}
        reason={extras.activity.find((a) => a.action === "withdrawn")?.remarks ?? null} more={more} />
      {canEdit && <Link className="btn-primary" href={`/requests/${ticketId}/edit`}>{t.status === "DRAFT" ? "Finish and submit" : "Correct and resubmit"}</Link>}
      <Changes status={t.status} activity={extras.activity} />
      <SplitWarning split={more?.split ?? null} />
      {quote && <p className="rounded-md bg-[#FFF3DB] px-4 py-3 text-[13.5px] text-[#8A5300]">{quote}</p>}
      <RouteRow route={route} />

      {t.status === "ASSIGNED_TO_PRODUCTION" && buyer && (
        <RecordOrder
          ticketId={ticketId} currency={t.itemCurrency} approved={more?.approved ?? null} margin={REAPPROVAL_MARGIN} canRecheck={t.flow === 2}
          saved={{
            supplier: more?.orderSupplier ?? extras.items.find((i) => i.supplier)?.supplier ?? "", number: more?.orderNumber ?? "",
            orderDate: more?.orderDate ?? "", expectedDate: more?.orderExpectedDate ?? "", amount: String(more?.orderAmount ?? more?.approved ?? ""),
          }}
        />
      )}
      {t.status === "ORDER_PLACED" && isProduction && <MarkDelivered ticketId={ticketId} />}
      {t.status === "DELIVERED_TO_REQUESTER" && own && <Receipt ticketId={ticketId} />}
      {actions && <section className="card p-5 md:max-w-xl"><h2 className="mb-3">Next action</h2>{actions}</section>}

      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-[999_1_560px] space-y-4">
          <section className="card p-2"><ItemsTable items={extras.items} currency={t.itemCurrency} total={t.itemCurrency === t.currency ? t.amount : null} /></section>
          {t.description && <section className="card p-5"><h2 className="mb-1">Why it is needed</h2><p className="max-w-[75ch] whitespace-pre-line text-[#2B2F3A]">{t.description}</p></section>}
          <Files
            ticketId={ticketId} canAdd={canUpload} canDelete={canDeleteFiles}
            files={extras.files.map((f) => ({ id: f.id, name: f.originalName, uploader: f.uploader, at: new Date(f.createdAt).toISOString(), preview: /^(application\/pdf|image\/(png|jpeg|gif|webp))$/.test(f.mimeType ?? "") }))}
          />
          {more?.orderNumber && t.status !== "ASSIGNED_TO_PRODUCTION" && (
            <section className="card p-5">
              <h2 className="mb-3">Order</h2>
              <Facts list={[["Supplier", more.orderSupplier ?? ""], ["Order number", more.orderNumber], ["Ordered", day(more.orderDate)], ["Expected", day(more.orderExpectedDate)], ["Final amount", money(more.orderAmount, t.itemCurrency)]]} />
            </section>
          )}
          <section className="card p-5"><Facts list={allFacts} /></section>
        </div>
        <div className="min-w-0 flex-[1_1_320px] xl:max-w-[400px]">
          <TicketComments ticketId={ticketId} events={events} readOnly={readOnly} />
        </div>
      </div>

      {route.mine && <DecisionButtons
          ticketId={ticketId} requestId={t.requestId} requester={t.requesterName} amount={money(t.amount, t.currency)}
          large={(more?.amountInr ?? t.amount ?? 0) > LARGE} board={route.board} finance={route.finance} budget={more?.budget ?? null}
          className="-mx-4 px-4 py-3 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8"
        />}
    </div>
  );
}

/** Above ₹5 lakh, approving asks "are you sure" once. */
const LARGE = 500000;

function Facts({ list }: { list: [string, string][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-[repeat(auto-fit,minmax(170px,1fr))]">
      {list.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs text-[#566074]">{k}</dt><dd className="break-words text-[13.5px] font-medium">{v}</dd></div>)}
    </dl>
  );
}

function WhereItIs({ status, days, route, requester, rejection, reason, more }: {
  status: string; days: number; route: Route; requester: string; rejection: Props["rejection"]; reason: string | null; more: More | null;
}) {
  const waited = days < 1 ? "since today" : `for ${days} day${days > 1 ? "s" : ""}`;
  const at = progress(route);
  if (rejection) return <Banner tone="red" title={`Rejected${rejection.stage ? ` at ${rejection.stage}` : ""}${rejection.by ? ` by ${rejection.by}` : ""}`} text={rejection.remarks} />;
  if (status === "RETURNED_FOR_DETAILS") return <Banner tone="orange" title={`Sent back to ${requester} for details`} text={route.remarks} />;
  if (status === "WITHDRAWN") return <Banner tone="grey" title="Withdrawn" text={reason} />;
  if (status === "DRAFT") return <Banner tone="grey" title="Draft" text="Not submitted, so nobody else has been asked." />;
  if (status === "PENDING_DOA_APPROVAL" && at) {
    return <Banner tone={route.mine ? "orange" : "amber"} title={route.mine ? "Your approval is needed" : `With ${at.current} ${waited}`} text={`${at.joint ? "Both must approve. " : ""}${at.then}`} />;
  }
  if (status.startsWith("PENDING_")) return <Banner tone="amber" title={`Waiting for approval ${waited}`} />;
  if (status === "ASSIGNED_TO_PRODUCTION") return <Banner tone="blue" title="Approved. Waiting to be ordered" text="The Procurement Team records the order here." />;
  if (status === "ORDER_PLACED") return <Banner tone="blue" title={more?.orderSupplier ? `Ordered from ${more.orderSupplier}` : "Ordered"} text={more?.orderExpectedDate ? `Expected ${day(more.orderExpectedDate)}.` : null} />;
  if (status === "DELIVERED_TO_REQUESTER") return <Banner tone="orange" title="Delivered" text={`Waiting for ${requester} to confirm it arrived.`} />;
  return <Banner tone="green" title="Received and closed" />;
}
