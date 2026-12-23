/** End-to-end check of the request flow against a real database. Needs a throwaway DB with the DoA migrations and personas. */
import assert from "node:assert/strict";
import { query, queryOne } from "../src/lib/db";
import { decide, submitRequest } from "../src/lib/doa/requests";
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
    await decide(id, "approve", users.find((u) => u.id === step.assigneeIds[0])!);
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
  const same = await submitRequest(b, input(550000), requester);
  assert.equal(same.restarted, false);
  assert.equal((await active(b))[0].stepKey, first.stepKey);
  const cleared = await queryOne<{ actedBy: string | null }>("SELECT acted_by FROM ticket_approval_steps WHERE ticket_id = $1 AND step_key = $2", [b, first.stepKey]);
  assert.equal(cleared!.actedBy, null);
  console.log("PASS reject and redo goes back one step and clears the old decision");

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
  process.exit(0);
}

main().catch((e) => {
  console.error("FAIL", e);
  process.exit(1);
});
