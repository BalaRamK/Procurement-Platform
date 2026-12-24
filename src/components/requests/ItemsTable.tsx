import type { LineItem } from "@/lib/doa/views";
import { money } from "@/components/doa/ui";

/** Every line of a request with supplier, quantity, unit price and total. Scrolls sideways on a narrow screen. */
export function ItemsTable({ items, currency, total }: { items: LineItem[]; currency: string; total: number | null }) {
  const amount = (i: LineItem) => (i.price == null ? "" : money(i.price * (i.quantity ?? 1), currency));
  const row = (it: LineItem, i: number) => (
    <li key={i} className="flex justify-between gap-4 border-b border-[#ECEEF2] py-2.5 last:border-b-0">
      <span className="min-w-0">
        <span className="block font-medium">{it.name}</span>
        <span className="block text-[12.5px] text-[#566074]">{it.quantity ?? 1} × {it.price == null ? "no price" : money(it.price, currency)}{it.supplier ? ` · ${it.supplier}` : ""}</span>
      </span>
      <span className="shrink-0 font-medium tabular-nums">{amount(it)}</span>
    </li>
  );
  return (
    <>
    {/* on a phone each item is a short row, so nothing scrolls sideways */}
    <div className="px-2 text-[13.5px] sm:hidden">
      <ul>{items.slice(0, 2).map(row)}</ul>
      {items.length > 2 && (
        <details className="border-t border-[#ECEEF2]">
          <summary className="min-h-10 cursor-pointer py-2.5 font-medium">Show {items.length - 2} more line{items.length > 3 ? "s" : ""}</summary>
          <ul>{items.slice(2).map(row)}</ul>
        </details>
      )}
    </div>
    <div className="hidden overflow-x-auto sm:block">
      <table className="w-full min-w-[480px] text-[13.5px]">
        <caption className="sr-only">Items</caption>
        <thead>
          <tr className="border-b border-[#DCDFE6]">
            {["Item", "Supplier", "Qty", "Unit price", "Total"].map((h, i) => <th key={h} scope="col" className={`px-3 ${i > 1 ? "text-right" : "text-left"}`}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={i} className="border-b border-[#ECEEF2] align-top last:border-b-0">
              <th scope="row" className="px-3 py-2.5 text-left font-medium">
                {it.name}
                {(it.bomId || it.description) && <span className="block max-w-[46ch] text-[12.5px] font-normal text-[#566074]">{[it.bomId, it.description].filter(Boolean).join(" · ")}</span>}
              </th>
              <td className="px-3 py-2.5">{it.supplier ?? <span className="text-[#566074]">Not given</span>}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{it.quantity ?? 1}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{it.price == null ? "" : money(it.price, currency)}</td>
              <td className="px-3 py-2.5 text-right font-medium tabular-nums">{amount(it)}</td>
            </tr>
          ))}
        </tbody>
        {total != null && items.length > 1 && (
          <tfoot><tr className="border-t border-[#DCDFE6]"><th scope="row" colSpan={4} className="px-3 py-2.5 text-left font-semibold">Total</th><td className="px-3 py-2.5 text-right font-semibold tabular-nums">{money(total, currency)}</td></tr></tfoot>
        )}
      </table>
    </div>
    </>
  );
}
