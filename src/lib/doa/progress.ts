/** "Where is it now?" in words, worked out from the drawn route. */
import type { Route, RouteNode } from "./views";
import { shortStep } from "@/components/doa/ui";

/** The stages after approval; everything before them is an approval. */
const AFTER = ["Production", "Order", "Delivery"];
const names = (nodes: RouteNode[]) => nodes.map((n) => shortStep(n.label)).join(" and ");

export function progress(route: Route) {
  const approvals = route.stages.filter((s) => !AFTER.includes(s[0].key) && s.some((n) => n.state !== "skipped"));
  const at = approvals.findIndex((s) => s.some((n) => n.state === "current"));
  if (at < 0) return null;
  const current = approvals[at].filter((n) => n.state === "current");
  const next = approvals.slice(at + 1).find((s) => s.some((n) => n.state === "next"));
  return {
    step: at + 1,
    of: approvals.length,
    current: names(current),
    joint: current.length > 1,
    partners: names(current),
    then: next ? `Then ${names(next)}.` : "Then the order is placed.",
  };
}
