"use client";

/** A spreadsheet opens a cell starting with = + - or @ as a formula, so those are kept as text. */
const cell = (v: string | number) => {
  const text = typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return `"${text.replace(/"/g, '""')}"`;
};

/** Saves the list on screen as a file that opens in Excel. */
export function DownloadCsv({ name, head, rows }: { name: string; head: string[]; rows: (string | number)[][] }) {
  function save() {
    const csv = [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
    // the byte-order mark tells Excel it is UTF-8, so names and ₹ come through
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: name });
    a.click();
    URL.revokeObjectURL(url);
  }
  return <button type="button" className="btn-secondary" disabled={rows.length === 0} onClick={save}>Download</button>;
}
