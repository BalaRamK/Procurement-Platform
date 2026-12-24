import { test } from "node:test";
import assert from "node:assert/strict";
import { contentDisposition } from "../src/lib/attachments";

test("a file name with characters a header cannot carry still downloads", () => {
  const name = "Inquiry（Receipt Number：413764）.eml";
  const header = contentDisposition(name, false);
  assert.doesNotThrow(() => new Headers({ "Content-Disposition": header }));
  assert.match(header, /^attachment; filename="Inquiry_Receipt Number_413764_\.eml"; filename\*=UTF-8''/);
  assert.equal(decodeURIComponent(header.split("UTF-8''")[1]), name);
});

test("quotes and line breaks cannot break out of the header", () => {
  const header = contentDisposition('a"\r\nb (1)\'.pdf', true);
  assert.equal(header, `inline; filename="ab (1)'.pdf"; filename*=UTF-8''ab%20%281%29%27.pdf`);
});
