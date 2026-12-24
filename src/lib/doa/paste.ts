/** Rows copied from a spreadsheet, in the order the items table shows them: item, supplier, quantity, unit price. */
export type PastedItem = { name: string; supplier: string; quantity: string; price: string };

const number = (text: string) => {
  const clean = text.replace(/[₹$€,\s]/g, "");
  return clean !== "" && Number.isFinite(Number(clean)) ? clean : "";
};

export function parsePastedItems(text: string): PastedItem[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.split("\t").map((c) => c.trim()))
    .filter((cells) => cells.some((c) => c !== ""))
    // a heading row copied along with the data
    .filter((cells, i) => !(i === 0 && /^(item|name|description)/i.test(cells[0]) && !number(cells[2] ?? "") && !number(cells[3] ?? "")))
    .map(([name = "", supplier = "", quantity = "", price = ""]) => ({ name, supplier, quantity: number(quantity) || "1", price: number(price) }));
}
