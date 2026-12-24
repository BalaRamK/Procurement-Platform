import type { Route, RouteNode } from "@/lib/doa/views";
import { Icon, shortStep } from "./ui";

const SPOKEN: Record<RouteNode["state"], string> = { done: "done", current: "waiting now", next: "not started", skipped: "skipped", stopped: "stopped here" };

function Node({ node }: { node: RouteNode }) {
  const now = node.state === "current";
  const stopped = node.state === "stopped";
  return (
    <div aria-current={now ? "step" : undefined} className={`flex items-center gap-2 rounded-md border px-2.5 py-2 ${now ? "border-[#F9C2B2] bg-[#FFEDE6]" : stopped ? "border-[#F1B7B1] bg-[#FEE8E6]" : "border-[#DCDFE6] bg-white"}`}>
      <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${node.state === "done" ? "bg-[#050404] text-white" : now ? "border-2 border-[#F76641] bg-white" : stopped ? "bg-[#B42318] text-white" : "border-2 border-[#C3C8D2] bg-white"}`}>
        {node.state === "done" && <Icon name="check" size={11} />}
        {stopped && <Icon name="close" size={10} />}
        {now && <span className="h-2 w-2 rounded-full bg-[#F76641]" />}
      </span>
      <span className="min-w-0">
        <span className={`block whitespace-nowrap text-[13px] font-medium leading-tight ${now ? "text-[#B8360F]" : node.state === "next" || node.state === "skipped" ? "text-[#566074]" : "text-[#050404]"}`}>{shortStep(node.label)}<span className="sr-only">, {SPOKEN[node.state]}</span></span>
        {node.note && <span className="block max-w-[180px] truncate text-[12px] leading-snug text-[#566074]" title={node.note}>{node.note}</span>}
      </span>
    </div>
  );
}

/** The approval route, drawn from the request's own steps. People who approve together are stacked. */
export function RouteStrip({ route }: { route: Route }) {
  return (
    <ol aria-label="Approval route" className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-y-3">
      {route.stages.map((stage, i) => (
        <li key={stage[0].key} className="flex items-center">
          {i > 0 && <span aria-hidden="true" className={`mr-2 hidden h-0.5 w-[14px] sm:block ${stage.some((n) => n.state !== "next") ? "bg-[#050404]" : "bg-[#C3C8D2]"}`} />}
          <div className="flex w-full flex-col gap-1.5">{stage.map((n) => <Node key={n.key} node={n} />)}</div>
        </li>
      ))}
    </ol>
  );
}

function Dot({ state }: { state: RouteNode["state"] }) {
  const look = state === "done" ? "bg-[#050404] text-white" : state === "current" ? "border-[8px] border-[#F76641]" : state === "stopped" ? "bg-[#B42318] text-white"
    : state === "next" ? "border-2 border-[#7A8292]" : "border-2 border-[#C3C8D2]";
  return (
    <span aria-hidden="true" className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${look}`}>
      {state === "done" && <Icon name="check" size={13} />}
      {state === "stopped" && <Icon name="close" size={12} />}
    </span>
  );
}

/** The whole route in one even row (a list on a phone). People who approve together share a column. */
export function RouteRow({ route }: { route: Route }) {
  return (
    <ol aria-label="Approval route" className="card flex flex-col gap-3 p-4 sm:grid sm:auto-cols-[minmax(96px,1fr)] sm:grid-flow-col sm:gap-1 sm:overflow-x-auto sm:px-2 sm:text-center">
      {route.stages.map((stage) => {
        const state = (["stopped", "current", "done", "next"] as const).find((x) => stage.some((n) => n.state === x)) ?? "skipped";
        const notes = Array.from(new Set(stage.map((n) => n.note).filter(Boolean)));
        return (
          <li key={stage[0].key} aria-current={state === "current" ? "step" : undefined} className="flex items-start gap-3 sm:flex-col sm:items-center sm:gap-1.5">
            <Dot state={state} />
            <span className="min-w-0 sm:w-full sm:px-1">
              <span className={`block text-[13px] leading-tight ${state === "next" || state === "skipped" ? "text-[#566074]" : "font-semibold"}`}>
                {stage.map((n) => shortStep(n.label)).join(" + ")}<span className="sr-only">, {SPOKEN[state]}</span>
              </span>
              {notes.map((note) => <span key={note} className={`mt-0.5 block text-[12px] leading-snug ${state === "current" ? "font-semibold text-[#B8360F]" : "text-[#566074]"}`}>{note}</span>)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
