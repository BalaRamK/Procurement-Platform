/**
 * What happens to a request's approval steps: activate, approve, reject, send back for details, resume.
 * Pure functions (no database, no clock). Each returns new steps and leaves the input untouched.
 */
import { reworkTarget } from "./engine";
import type { ResolvedStep } from "./types";

export type StepState = "WAITING" | "ACTIVE" | "APPROVED" | "SKIPPED" | "COVERED" | "REJECTED" | "RETURNED";

export type FlowStep = ResolvedStep & { state: StepState; actedBy?: string | null };

export type FlowOutcome = "PENDING" | "APPROVED" | "REJECTED" | "RETURNED";

export type FlowErrorCode = "NOT_YOUR_STEP" | "REMARKS_REQUIRED";

export function flowError(code: FlowErrorCode, message: string) {
  return Object.assign(new Error(message), { flowErrorCode: code });
}

/**
 * Makes the next step (or joint group) ACTIVE unless one already is. A step is COVERED only here, and only when the person
 * who would act on it has themselves already approved an earlier step: one approval per person, never an approval by proxy.
 * When nothing is left to act on, the request is approved.
 */
export function activate(steps: FlowStep[]): { steps: FlowStep[]; outcome: FlowOutcome } {
  if (steps.some((s) => s.state === "ACTIVE")) return { steps, outcome: "PENDING" };
  const out = steps.slice();
  for (;;) {
    const next = out.find((s) => s.state === "WAITING");
    if (!next) return { steps: out, outcome: "APPROVED" };
    const approvedBy = out.filter((s) => s.state === "APPROVED" && s.actedBy).map((s) => s.actedBy as string);
    let activated = false;
    for (let i = 0; i < out.length; i++) {
      const s = out[i];
      if (s.state !== "WAITING" || !(s === next || (next.group !== null && s.group === next.group))) continue;
      const person = s.assigneeIds[0];
      if (s.kind === "APPROVAL" && person && approvedBy.indexOf(person) >= 0) out[i] = { ...s, state: "COVERED", coveredBy: person };
      else {
        out[i] = { ...s, state: "ACTIVE" };
        activated = true;
      }
    }
    if (activated) return { steps: out, outcome: "PENDING" };
  }
}

/** Fresh steps for a newly submitted request. */
export function startFlow(resolved: ResolvedStep[]) {
  return activate(waiting(resolved));
}

function waiting(resolved: ResolvedStep[]): FlowStep[] {
  return resolved.map((s): FlowStep => ({ ...s, state: s.status === "SKIPPED_REQUESTER" ? "SKIPPED" : "WAITING", actedBy: null }));
}

/** The ACTIVE steps this person can decide. */
export function stepsFor(steps: FlowStep[], userId: string) {
  return steps.filter((s) => s.state === "ACTIVE" && s.assigneeIds.indexOf(userId) >= 0);
}

function mine(steps: FlowStep[], userId: string) {
  const own = stepsFor(steps, userId);
  if (own.length === 0) throw flowError("NOT_YOUR_STEP", "This request is not waiting for your approval.");
  return own;
}

/**
 * Approves the step waiting for this person. In a joint group one person fills one seat: if they could also act for their
 * partner (as an alternate) the partner's step stays open for its own holder. Holding both positions covers both.
 */
export function approve(steps: FlowStep[], userId: string) {
  const own = mine(steps, userId);
  const primary = own.filter((s) => s.assigneeIds[0] === userId);
  const keys = (primary.length > 0 ? primary : own.slice(0, 1)).map((s) => s.key);
  return activate(steps.map((s) => (keys.indexOf(s.key) >= 0 ? { ...s, state: "APPROVED" as const, actedBy: userId } : s)));
}

/** "Reject": the whole request ends here and cannot be re-submitted. */
export function reject(steps: FlowStep[], userId: string, remarks: string): { steps: FlowStep[]; outcome: FlowOutcome } {
  const keys = mine(steps, userId).map((s) => s.key);
  if (!remarks.trim()) throw flowError("REMARKS_REQUIRED", "Give a reason for rejecting.");
  return { steps: steps.map((s) => (keys.indexOf(s.key) >= 0 ? { ...s, state: "REJECTED" as const } : s)), outcome: "REJECTED" };
}

/** "Reject and redo details": back to the requester. `returnedKey` is remembered for resume(). */
export function sendBack(steps: FlowStep[], userId: string, remarks: string) {
  const own = mine(steps, userId);
  if (!remarks.trim()) throw flowError("REMARKS_REQUIRED", "Say what needs to be corrected.");
  const keys = own.map((s) => s.key);
  return {
    steps: steps.map((s) => {
      if (keys.indexOf(s.key) >= 0) return { ...s, state: "RETURNED" as const };
      // a joint partner who has not decided waits until the request comes back
      return s.state === "ACTIVE" ? { ...s, state: "WAITING" as const } : s;
    }),
    outcome: "RETURNED" as FlowOutcome,
    returnedKey: keys[0],
  };
}

/**
 * After the requester corrects the details and the route is the same: go back one step and move forward again.
 * (When the route changed, the caller starts again with startFlow.) `fresh` carries today's holders for the reopened steps.
 */
export function resume(steps: FlowStep[], returnedKey: string, fresh: ResolvedStep[]) {
  const { resetKeys } = reworkTarget(steps, returnedKey);
  const latest = waiting(fresh);
  return activate(
    steps.map((s): FlowStep => {
      if (resetKeys.indexOf(s.key) < 0) return s;
      return latest.find((x) => x.key === s.key) as FlowStep;
    })
  );
}
