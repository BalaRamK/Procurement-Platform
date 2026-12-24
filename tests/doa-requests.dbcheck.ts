/** End-to-end check of the request flow against a real database. Needs a throwaway DB with the DoA migrations and personas. */
import assert from "node:assert/strict";
import { query, queryOne } from "../src/lib/db";
import { decide, submitRequest } from "../src/lib/doa/requests";
import { recordOrder, remind, reportProblem, withdraw } from "../src/lib/doa/lifecycle";
import { inboxCounts, listTickets, visibleSql } from "../src/lib/doa/views";
import { canAccessTicket, isReadOnlyViewer } from "../src/lib/ticket-access";
import type { RequestInput } from "../src/lib/doa/types";

async function user(local: string) {
  const u = await queryOne<{ id: string; email: string }>("SELECT id, email FROM users WHERE email = $1", [`${local}@doa.test`]);
  assert.ok(u, local);
  return u;
}
const status = async (id: string) => (await queryOne<{ status: string }>("SELECT status FROM tickets WHERE id = $1", [id]))!.status;
const active = (id: string) =>
  query<{ stepKey: string; assigneeIds: string[] }>(
    "SELECT step_key, assignee_ids::text[] AS assignee_ids FROM ticket_approval_steps WHERE ticket_id = $1 AND state = 'ACTIVE' ORDER BY seq", [id]);

async function draft(requesterId: string) {
  return (await queryOne<{ id: string }>(
    "INSERT INTO tickets (title, requester_name, department, team_name, requester_id) VALUES ('t','r','Innovation','INNOVATION',$1) RETURNING id",
    [requesterId]))!.id;
}
const input = (amount: number): RequestInput => ({ expenseHead: "INNOVATION_RD", budget: "BUDGETED", legalDocuments: false, items: [{ amount, currency: "INR" }] });

async function approveAll(id: string) {
  const users = await query<{ id: string; email: string }>("SELECT id, email FROM users");
  for (let i = 0; i < 20 && (await status(id)) === "PENDING_DOA_APPROVAL"; i++) {
    const [step] = await active(id);
    await decide(id, "approve", users.find((u) => u.id === step.assigneeIds[0])!, "", "BUDGETED");
  }
}

async function main() {
  const requester = await user("requester.innovation");

  const a = await draft(requester.id);
  await assert.rejects(submitRequest(a, input(500000), await user("ceo")), /Only the requester/);
  assert.equal((await submitRequest(a, input(500000), requester)).status, "PENDING_DOA_APPROVAL");
  await assert.rejects(submitRequest(a, input(500000), requester), /cannot be submitted again/);
  await assert.rejects(decide(a, "approve", requester), /cannot decide your own request/);
  await approveAll(a);
  assert.equal(await status(a), "ASSIGNED_TO_PRODUCTION");
  console.log("PASS full approval reaches production");

  const b = await draft(requester.id);
  await submitRequest(b, input(500000), requester);
  const first = (await active(b))[0];
  const firstUser = (await queryOne<{ id: string; email: string }>("SELECT id, email FROM users WHERE id = $1", [first.assigneeIds[0]]))!;
  await decide(b, "approve", firstUser);
  const second = (await active(b))[0];
  const secondUser = (await queryOne<{ id: string; email: string }>("SELECT id, email FROM users WHERE id = $1", [second.assigneeIds[0]]))!;
  await decide(b, "redo", secondUser, "fix the price");
  assert.equal(await status(b), "RETURNED_FOR_DETAILS");
  const same = await submitRequest(b, input(450000), requester);
  assert.equal(same.restarted, false);
  assert.equal((await active(b))[0].stepKey, first.stepKey);
  const cleared = await queryOne<{ actedBy: string | null }>("SELECT acted_by FROM ticket_approval_steps WHERE ticket_id = $1 AND step_key = $2", [b, first.stepKey]);
  assert.equal(cleared!.actedBy, null);
  console.log("PASS reject and redo goes back one step and clears the old decision");

  await decide(b, "redo", firstUser, "same again");
  assert.equal((await submitRequest(b, input(450000), requester)).restarted, false);
  await decide(b, "approve", firstUser);
  await decide(b, "redo", secondUser, "price is out of date");
  assert.equal((await submitRequest(b, input(460000), requester)).restarted, true);
  assert.equal((await active(b))[0].stepKey, first.stepKey);
  console.log("PASS a higher amount starts again from the first step, even on the same route");

  await decide(b, "redo", firstUser, "now much bigger");
  const bigger = await submitRequest(b, input(6000000), requester);
  assert.equal(bigger.restarted, true);
  assert.ok(bigger.steps.some((s) => s.key === "ceo"));
  console.log("PASS a changed route starts again from the first step");

  const rejecter = (await queryOne<{ id: string; email: string }>("SELECT id, email FROM users WHERE id = $1", [(await active(b))[0].assigneeIds[0]]))!;
  await decide(b, "reject", rejecter, "not needed");
  assert.equal(await status(b), "REJECTED");
  await assert.rejects(submitRequest(b, input(500000), requester), /cannot be submitted again/);
  console.log("PASS a rejected request is final");

  const c = await draft(requester.id);
  await submitRequest(c, input(500000), requester);
  const who = (await queryOne<{ id: string; email: string }>("SELECT id, email FROM users WHERE id = $1", [(await active(c))[0].assigneeIds[0]]))!;
  const results = await Promise.allSettled([decide(c, "approve", who), decide(c, "approve", who)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  console.log("PASS two clicks at once approve only once");

  const buyer = { ...(await user("ceo")), roles: ["PRODUCTION"] };
  const owner = { ...requester, roles: ["REQUESTER"] };
  const order = (amount: number) => ({ supplier: "Vendor A", number: "PO-1", orderDate: "2026-01-05", expectedDate: "2026-01-20", amount });
  /** A draft with a real line and total, as the form saves it. */
  const priced = async (amount: number) => {
    const id = await draft(requester.id);
    await query("INSERT INTO ticket_line_items (ticket_id, sort_order, component_name, cost_per_item, quantity) VALUES ($1,0,'Part',$2,1)", [id, amount]);
    await query("UPDATE tickets SET estimated_cost = $2, cost_currency = 'INR' WHERE id = $1", [id, amount]);
    await submitRequest(id, input(amount), requester);
    return id;
  };

  const d = await priced(100000);
  await approveAll(d);
  await assert.rejects(recordOrder(d, owner, order(100000)), /Only the Procurement Team/);
  assert.equal((await recordOrder(d, buyer, order(150000))).reapproval, true);
  assert.equal(await status(d), "PENDING_DOA_APPROVAL");
  await assert.rejects(recordOrder(d, buyer, order(150000)), /not waiting to be ordered/);
  await approveAll(d);
  assert.equal((await recordOrder(d, buyer, order(152000))).reapproval, false);
  assert.equal(await status(d), "ORDER_PLACED");
  console.log("PASS an order well above the approval is approved again first");

  await query("UPDATE tickets SET status = 'DELIVERED_TO_REQUESTER', delivered_at = now() WHERE id = $1", [d]);
  await assert.rejects(reportProblem(d, { ...owner, id: "00000000-0000-0000-0000-000000000000" }, "x"), /Only the requester/);
  await reportProblem(d, owner, "one is broken");
  assert.equal(await status(d), "ORDER_PLACED");
  console.log("PASS a delivery problem goes back to Procurement");

  const e = await priced(100000);
  await assert.rejects(withdraw(e, owner, "  "), /Say why/);
  await remind(e, owner);
  await assert.rejects(remind(e, owner), /last 24 hours/);
  await withdraw(e, owner, "no longer needed");
  assert.equal(await status(e), "WITHDRAWN");
  assert.equal((await active(e)).length, 0);
  await assert.rejects(withdraw(e, owner, "again"), /cannot be withdrawn/);
  await assert.rejects(decide(e, "approve", await user("ceo")), /not waiting for approval/);
  console.log("PASS a withdrawn request is finished");

  const f = await priced(100000);
  let changed = false;
  for (let i = 0; i < 20 && (await status(f)) === "PENDING_DOA_APPROVAL"; i++) {
    const step = (await queryOne<{ role: string; who: string }>(
      "SELECT role, assignee_ids[1]::text AS who FROM ticket_approval_steps WHERE ticket_id = $1 AND state = 'ACTIVE' ORDER BY seq LIMIT 1", [f]))!;
    const who = (await queryOne<{ id: string; email: string }>("SELECT id, email FROM users WHERE id = $1", [step.who]))!;
    if (step.role === "FC" && !changed) {
      await assert.rejects(decide(f, "approve", who), /Confirm whether this is budgeted/);
      await decide(f, "approve", who, "", "UNBUDGETED");
      changed = true;
    } else await decide(f, "approve", who, "", "UNBUDGETED");
  }
  assert.ok(changed, "the route had a Finance Controller step");
  assert.equal((await queryOne<{ budgetType: string }>("SELECT budget_type FROM tickets WHERE id = $1", [f]))!.budgetType, "UNBUDGETED");
  assert.equal(await status(f), "ASSIGNED_TO_PRODUCTION");
  console.log("PASS Finance corrects the budget status and the route follows");

  // above 2 lakh, unbudgeted adds the CTO and the CEO, and moves Head Innovation to where the SPOC was
  const g = await priced(500000);
  for (let i = 0; i < 20 && (await status(g)) === "PENDING_DOA_APPROVAL"; i++) {
    const step = (await queryOne<{ who: string }>(
      "SELECT assignee_ids[1]::text AS who FROM ticket_approval_steps WHERE ticket_id = $1 AND state = 'ACTIVE' ORDER BY seq LIMIT 1", [g]))!;
    const who = (await queryOne<{ id: string; email: string }>("SELECT id, email FROM users WHERE id = $1", [step.who]))!;
    await decide(g, "approve", who, "", "UNBUDGETED");
  }
  const took = await query<{ positionCode: string }>("SELECT position_code FROM ticket_approval_steps WHERE ticket_id = $1 AND state = 'APPROVED' ORDER BY seq", [g]);
  for (const needed of ["HEAD_INNOVATION", "CTO", "FC", "CFO", "CEO"]) assert.ok(took.some((s) => s.positionCode === needed), `${needed} approved`);
  assert.equal(await status(g), "ASSIGNED_TO_PRODUCTION");
  console.log("PASS a budget correction still asks everyone the new route names");
  // what the requester changed after a send back is noted for whoever approves next
  const h = await priced(100000);
  const sender = (await queryOne<{ id: string; email: string }>("SELECT id, email FROM users WHERE id = $1", [(await active(h))[0].assigneeIds[0]]))!;
  await decide(h, "redo", sender, "cheaper one please");
  await query("UPDATE ticket_line_items SET cost_per_item = 90000 WHERE ticket_id = $1", [h]);
  await query("UPDATE tickets SET estimated_cost = 90000, title = 'Cheaper part' WHERE id = $1", [h]);
  await submitRequest(h, input(90000), requester);
  const note = (await queryOne<{ remarks: string }>("SELECT remarks FROM approval_logs WHERE ticket_id = $1 AND action = 'resubmitted'", [h]))!.remarks;
  assert.match(note, /Title: t → Cheaper part/);
  assert.match(note, /Part, unit price: ₹1,00,000 → ₹90,000/);
  console.log("PASS a resubmitted request lists what changed");

  // an auditor reads submitted requests, not drafts, and has nothing to do
  const auditor = await user("auditor");
  const unsent = await draft(requester.id);
  const viewer = { id: auditor.id, role: "AUDITOR" as const, team: null };
  const seen = (await listTickets(viewer, visibleSql(viewer), {}, undefined, 1000)).map((t) => t.id);
  assert.ok(seen.includes(h) && seen.includes(a) && !seen.includes(unsent));
  assert.equal((await inboxCounts(viewer)).todo, 0);
  const ticket = { requesterId: requester.id, status: "PENDING_DOA_APPROVAL" as const, teamName: "INNOVATION" as const };
  assert.equal(await canAccessTicket(["AUDITOR"], null, ticket, h, auditor.id), true);
  assert.equal(await isReadOnlyViewer(["AUDITOR"], null, ticket, h, auditor.id), true);
  await assert.rejects(decide(h, "approve", auditor));
  console.log("PASS an auditor can read and cannot decide");
  process.exit(0);
}

main().catch((e) => {
  console.error("FAIL", e);
  process.exit(1);
});
