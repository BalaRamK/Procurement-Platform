# Procurement platform: what it needs next

Research of 23 December 2026: features of other purchasing products, what each kind of user needs, design patterns,
and how easy things are to find. It is about the new version.

**In one line:** approval routing is strong; what happens around it (withdrawing, asking, ordering, receiving, proving)
is thin, and the screens can be calmer and clearer.

Effort: S is small, M medium, L large. Effort and ranking are estimates.

## Already fixed (not yet committed)

1. Search box at every screen width; Ctrl K works on a phone.
2. "Waiting for" days count from when the current step started.
3. Lists say when they show only part; the board links to closed and rejected requests.
4. "New request" no longer bounces you when another role is active.
5. The away page names your alternate, or warns that there is none.

## A. Before going live: records and controls

| # | What is missing | Build | Effort |
|---|---|---|---|
| A1 | A Super Admin can permanently delete any request, with its approval history and files. | Cancel with a reason; no deletion once submitted. | S |
| A2 | Changes to limits, approvers and exchange rates keep no history. These decide who approves money. | A change log: who, when, before, after. Also log file changes and automatic closing. | M |
| A3 | A submitted request cannot be withdrawn or cancelled. | Withdraw, with a reason. | M |
| A4 | "Order placed" records nothing. | Supplier, order number, date, final amount, expected date, order file. | S to M |
| A5 | The order can cost more than was approved, unseen. | Send it back for approval beyond an agreed margin. | M |
| A6 | A delivery can only be confirmed, and closes by itself after 48 hours. | "Something is missing or damaged"; remind instead of closing silently. | M |
| A7 | Only urgent requests get reminders. | Reminders for every waiting step. | S to M |
| A8 | The requester picks "Budgeted", which changes the route, and nobody confirms it. | Finance confirms it at their step. | S |
| A9 | The new form drops details buyers use: delivery place, item description, part numbers, file upload of items. | Bring back what is still needed. | M |
| A10 | No backup or restore step is written down. | Confirm backups and try one restore. | S |

## B. Before going live: everyday use

| # | Change | Effort |
|---|---|---|
| B1 | Save an unfinished draft. Today "Save draft" demands every required field. | S to M |
| B2 | Decision bar with three buttons (Reject, Send back, Approve). Reject and Send back open a labelled reason box. Show "Approved, now with <name>". Guard against a double tap, and confirm only large amounts. | M |
| B3 | In the Inbox, show comments, supplier, unit price and exchange rate before the decision. | S |
| B4 | One set of status words and colours everywhere. "Send back" is today also "Reject and redo details" (check whether that wording is required), and looks the same as "Rejected". | S |
| B5 | Say why no approvers appear; never stay stuck on "Working..."; show when a comment fails to post. | S |

## C. Within a few months

**Design**

| Screen | Change | Effort |
|---|---|---|
| Approval route | One line ("Step 1 of 8: with you. Next: ...") that opens into a list; on the request page one even row, joint approvers stacked. | M |
| Inbox | Order: amount, warning, reason, facts, items, files, route, activity. Cards show age and urgency only, not your own step. | S |
| Requests | Open as a list, with a "Waiting on: <name>, 3 days" column. Narrow the empty board columns. Show names, not only initials. | M |
| New request | Items as a table on a computer (Enter adds a row, duplicate a row). Errors listed at the top and beside each field. Fixed total and Submit bar on a phone. | M |
| Phone | One row of views plus a "Filter" button; one action bar. | M |
| All screens | Loading, error and empty states; darker field borders; 12px smallest text. | S to M |
| Settings | A save bar that stays if saving fails; a searchable people picker. | M |

**Finding things**: search item names, suppliers and descriptions, and open an exact request number (S to M);
keep "Sent back to you" apart from drafts and count it in the Inbox number (S); one name per admin screen and drop the
duplicate Reports entry (S); plain role names and a line of help under Expense head and Budget (S).

**Features**

- Ask a question without sending the request back (M); show what changed after a correction (M).
- "Raise again" from a past request (S); keep earlier versions after corrections (S to M).
- Approvers choose who covers them (M); a buyer takes ownership of an order (S).
- Vendor list from Zoho Books (M), then a draft purchase order in Books on approval (M to L).
- Part deliveries by line (M); a rule for how many quotes are needed (M).
- Spend report, approval record to print for auditors, and a read-only auditor role (M).
- Mark micro and small suppliers and their payment due date (S). Finance should check the legal deadline.
- The bell shows the same events as email (M); a way to switch off single-key shortcuts, an accessibility rule (S).

## Later

Budgets showing what is left; Opex routing; contract end dates with reminders; bill and payment status from Zoho Books;
routing on the combined amount of split purchases; approval from email; an item catalogue; importing items from Excel.

## Not worth building

Invoice matching, payments and tax (leave to Zoho Books); a supplier portal or bank details; supplier-website shopping,
risk scores, contract drafting, AI negotiation, company cards, stock control; a command menu, saved views, a help centre;
approving several at once or by swipe (risky for spending); large workflow diagrams.

## Questions for the business

1. Where are purchase orders created today, and who owns the number?
2. How far may the final price exceed the approved amount before approval again? Do tax and freight count?
3. Who may withdraw or cancel a request, and until when, including after ordering?
4. Who confirms receipt, and is 48 hours right, including weekends?
5. Where do budgets live, and who confirms "Budgeted"? Must "Unbudgeted" have a written reason?
6. How many quotes are needed, above what amount, and who may waive that?
7. May an alternate approve at any time (as now), or only when the main approver is away?
8. Do new requests need project names and charge codes? The new form does not use the lists under "Request options".
9. How long must records be kept, and what do auditors ask for?
10. May the app write to Zoho Books? How is Opex approved until routing covers it?

## Limits of this research

- Web pages were mostly read through a summarising fetch tool. Zip, Ramp, Zoho, Precoro, Jira and Linear screens were
  partly seen as pictures. Brex, Deel, Coupa's screens and Material could not be viewed.
- Problems in the app were found by reading code and six screens. The main ones in part A were checked in the code, but
  not all were tried out. The design study did not view the settings, insights or production screens.

## Main sources

- Features: [Ramp](https://support.ramp.com/purchases-orders-in-ramp/),
  [Procurify](https://success.procurify.com/en/articles/9001628-how-to-partially-receive-an-item),
  [Precoro](https://help.precoro.com/calculating-and-tracking-the-available-budget-sum),
  [Zoho Procurement](https://www.zoho.com/sa/procurement/help/request-for-quotes/overview/),
  [Zoho Books](https://www.zoho.com/books/api/v3/purchase-order/)
- Design: [Zip, as shown in a public handbook](https://handbook.gitlab.com/handbook/business-technology/enterprise-applications/guides/zip-guide/),
  [Zoho Expense](https://www.zoho.com/us/expense/help/purchase-requests/view-all-purchase-requests/),
  [Linear](https://linear.app/docs/inbox),
  [Jira](https://confluence.atlassian.com/servicemanagementserver112/approving-a-service-project-request-1688903779.html),
  [GOV.UK error summary](https://design-system.service.gov.uk/components/error-summary/),
  [Atlassian status labels](https://atlassian.design/components/lozenge/usage)
- Accessibility: [WCAG: confirming financial actions](https://www.w3.org/WAI/WCAG22/Understanding/error-prevention-legal-financial-data),
  [WCAG: single-key shortcuts](https://www.w3.org/WAI/WCAG22/Understanding/character-key-shortcuts)
- Finding things: listed in [FINDABILITY-PLAN.md](FINDABILITY-PLAN.md)
