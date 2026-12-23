import assert from "node:assert/strict";
import test from "node:test";
import { resolveRoute } from "../src/lib/doa/engine";
import type { PositionHolders, RouteStep } from "../src/lib/doa/types";
import { approve, reject, resume, sendBack, startFlow, stepsFor, type FlowStep } from "../src/lib/doa/workflow";

const step = (key: string, group: string | null = null, kind: RouteStep["kind"] = "APPROVAL"): RouteStep => ({
  key, role: "CFO", position: key.toUpperCase(), label: key, kind, group,
});
const route = [step("recommender"), step("approval1"), step("fc", "fc_review"), step("procurement_head", "fc_review"), step("cfo")];
const holders: Record<string, PositionHolders> = {};
for (const s of route) holders[s.position] = { primary: `u-${s.key}`, alternates: [] };
const resolved = () => resolveRoute(route, holders, "u-req").steps;
const states = (steps: FlowStep[]) => steps.map((s) => s.state);
const upTo = (...users: string[]) => users.reduce((steps, u) => approve(steps, u).steps, startFlow(resolved()).steps);

test("steps activate one at a time and the joint group needs both", () => {
  let steps = startFlow(resolved()).steps;
  assert.deepEqual(states(steps), ["ACTIVE", "WAITING", "WAITING", "WAITING", "WAITING"]);
  steps = upTo("u-recommender", "u-approval1");
  assert.deepEqual(states(steps), ["APPROVED", "APPROVED", "ACTIVE", "ACTIVE", "WAITING"]);
  steps = approve(steps, "u-fc").steps;
  assert.equal(steps[4].state, "WAITING", "one of the pair is not enough");
  steps = approve(steps, "u-procurement_head").steps;
  assert.equal(steps[4].state, "ACTIVE");
  assert.equal(approve(steps, "u-cfo").outcome, "APPROVED");
});

test("only the person whose turn it is can act, and a reason is required to refuse", () => {
  const steps = startFlow(resolved()).steps;
  assert.throws(() => approve(steps, "u-cfo"), /not waiting for your approval/);
  assert.throws(() => approve(steps, "u-req"), /not waiting for your approval/);
  assert.throws(() => reject(steps, "u-recommender", "  "), /reason/);
  assert.throws(() => sendBack(steps, "u-recommender", ""), /corrected/);
  assert.equal(reject(steps, "u-recommender", "no").outcome, "REJECTED");
  assert.equal(stepsFor(steps, "u-recommender").length, 1);
});

test("reject and redo goes back one step, then forward again", () => {
  const atCfo = upTo("u-recommender", "u-approval1", "u-fc", "u-procurement_head");
  const back = sendBack(atCfo, "u-cfo", "fix the quote");
  assert.equal(back.outcome, "RETURNED");
  assert.equal(back.returnedKey, "cfo");
  assert.equal(stepsFor(back.steps, "u-cfo").length, 0, "nobody can act while it is with the requester");
  const again = resume(back.steps, "cfo", resolved());
  assert.deepEqual(states(again.steps), ["APPROVED", "APPROVED", "ACTIVE", "ACTIVE", "WAITING"]);
});

test("a joint partner sending it back returns to the step before the pair, and both review again", () => {
  const atGroup = approve(upTo("u-recommender", "u-approval1"), "u-procurement_head").steps;
  const back = sendBack(atGroup, "u-fc", "wrong vendor");
  const again = resume(back.steps, back.returnedKey, resolved());
  assert.deepEqual(states(again.steps), ["APPROVED", "ACTIVE", "WAITING", "WAITING", "WAITING"]);
});

test("the first step sending it back gets it again", () => {
  const back = sendBack(startFlow(resolved()).steps, "u-recommender", "add details");
  assert.equal(resume(back.steps, "recommender", resolved()).steps[0].state, "ACTIVE");
});

test("a later step is covered only if that person really approved earlier, never because their alternate did", () => {
  const two = [step("cto"), step("ceo")];
  const held: Record<string, PositionHolders> = { CTO: { primary: "a", alternates: ["b"] }, CEO: { primary: "a", alternates: [] } };
  const start = startFlow(resolveRoute(two, held, "u-req").steps).steps;
  const byAlternate = approve(start, "b");
  assert.equal(byAlternate.outcome, "PENDING");
  assert.equal(byAlternate.steps[1].state, "ACTIVE", "the CEO still has to act");
  const byHimself = approve(start, "a");
  assert.equal(byHimself.outcome, "APPROVED");
  assert.equal(byHimself.steps[1].state, "COVERED");
});

test("one click cannot fill both seats of a joint step for someone who is only the other's alternate", () => {
  const pair = [step("cfo", "j"), step("ceo", "j")];
  const held: Record<string, PositionHolders> = { CFO: { primary: "cfo", alternates: [] }, CEO: { primary: "ceo", alternates: ["cfo"] } };
  const first = approve(startFlow(resolveRoute(pair, held, "u-req").steps).steps, "cfo");
  assert.equal(first.outcome, "PENDING");
  assert.equal(approve(first.steps, "ceo").outcome, "APPROVED");
});

test("the requester's other profiles can never act on their request", () => {
  const { steps } = resolveRoute([step("cfo")], { CFO: { primary: "me-2", alternates: ["backup"] } }, ["me", "me-2"]);
  assert.deepEqual(steps[0].assigneeIds, ["backup"]);
});
