"use client";

export function PrintButton() {
  return <button type="button" className="btn-secondary" onClick={() => window.print()}>Print or save as PDF</button>;
}
