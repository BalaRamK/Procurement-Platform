# DoA (Delegation of Authority) – decisions and open items

Source: `QNu_DOA_Matrix_Final_19Nov26.pptx`, Capex only (slides 6–12; limits at a glance on 16–17). Opex is out of scope for now,
but the design keeps spend type in the rules so Opex is later just more rows.

Status: planning only. Nothing is built yet. UI work is planned in `docs/UI-REFRESH-PLAN.md`, emails in `docs/EMAIL-PLAN.md`.

## Decided

| # | Topic | Decision |
|---|---|---|
| 1 | Boundaries | A limit belongs to the **lower** band, **for now**. Exactly ₹10L counts as "below 10L"; same for ₹2L, ₹5L, ₹50L, ₹1 Cr. Rule: `amount > limit` moves up. This matches slide 16 ("CEO *above* these limits"). |
| 2 | What is measured | **Both** the **request total** and the **largest single item** are tested against every row (line total = price × quantity). The request follows the most restrictive row either one matches. Both amounts are recorded. |
| 3 | Procurement/Production Head | Joint step with FC (both confirm the vendor-quote review). Per-head switch, **on** for Innovation, Engineering, BU, Procurement; **off** for Marketing, Admin, IT |
| 4 | Rejection | The approver chooses between **Reject** (the whole request is rejected and closed; it is final, cannot be re-submitted, and a **new request** has to be raised) and **Reject and redo details** (sent back to the requester; after the edit it goes **back one step**). See "Rejection and rework" below. |
| 5 | Expense head on the form | Requester picks from a list; allowed heads per user are kept in User access |
| 6 | Department CXO (IT purchases) | Kept in User access / role settings |
| 7 | SPOC / BU roles | Standard roles per BU/function, assigned in settings |
| 8 | Board resolution upload | A dedicated role for the uploader |
| 9 | Absence cover | In scope (see design) |
| 10 | Split-purchase checks | In scope (see design) |
| 11 | Zoho | Note to check later (see below) |

The design's "Request changes" button is replaced by **Reject and redo details** (decision 4).

## How the total and the largest item work together

Both are computed for every request and both are tested against each row's band; the most restrictive match decides the route.
Because the total is never smaller than the largest item, the **total decides in practice**, and the largest item is recorded and
shown to approvers. This closes the gap in the deck (a large total made of smaller items), and it applies the "single item" Board rows
to the total as well.

**This is stricter than the deck in one place:** the deck sends only a *single item* above ₹1 Cr (Innovation) or ₹50L (Engineering)
to the Board. With both measures, a request whose **total** is above those limits also goes to the Board, even if every item is smaller.

### Worked examples (to check the rules)

| # | Request | Result |
|---|---|---|
| 1 | Innovation, budgeted, one item exactly ₹10,00,000 | "Below 10L": Functional SPOC → Head Innovation → FC → CFO (stops at CFO) |
| 2 | Innovation, budgeted, one item ₹10,00,001 | Head Innovation → CTO → FC → CFO → CEO |
| 3 | BU, budgeted, 40 items × ₹8L (total ₹3.2 Cr) | By item: CFO only. By total: CEO. **CEO** (BU has no Board row) |
| 4 | Innovation, budgeted, 5 items × ₹30L (total ₹1.5 Cr) | By item: CEO. By total (above ₹1 Cr): **CFO + CEO, then Board** (the deck would stop at the CEO) |
| 5 | Admin, budgeted, one item exactly ₹1 Cr | Not above ₹1 Cr: Admin Manager → FC → CFO → CEO, no Board |
| 6 | Innovation, unbudgeted, exactly ₹2L | "Below 2L": CFO only. At ₹2.1L: CEO |
| 7 | Marketing, unbudgeted, ₹50,000 | Any unbudgeted: CMO → FC → CFO → CEO |
| 8 | IT, budgeted, ₹3L, requested by Marketing | IT Manager → CMO (the buying department's CXO) → FC → CFO |

These become the first automated tests for the route engine.

## Rejection and rework

At any step the approver gives a reason and chooses one of two actions:

1. **Reject.** The whole request is rejected and closed. It **cannot be re-submitted**; the requester raises a new request. (The
   current edit-and-re-submit after a rejection stays only for requests already on the old route.)
2. **Reject and redo details.** The request goes back to the requester to correct. When it is re-submitted it goes **back one step** to the
   previous approver, who re-approves the corrected details, and then it moves forward again through the step that sent it back.
   Approvals before that previous step stay valid.

Proposed handling of the awkward cases (please confirm):
- **First step** sends it back: there is no earlier step, so it returns to the same first step.
- **Joint step** (CFO + CEO) sends it back: both approvals are cleared; "back one step" means the step before the pair.
- **Previous step covered by the same person** (one approval per person): go back to the last earlier step held by a *different* person; if none, to the same person.
- **The correction changes the route** (an item crosses a limit, the budget status or expense head changes, the Legal flag changes):
  the route is recalculated and, since earlier approvals were for a different route, it **restarts from the first step**.
- **Emails and history:** the previous approver is told "details changed, please re-approve"; every rework round is recorded.
- Absence cover applies as usual (an alternate can do the re-approval).

## Defaults I am proposing (please confirm or change)

1. **Requester is the recommender:** that step is skipped and recorded as "raised by the recommender".
2. **One approval per person:** a person who appears more than once in a route approves once; later steps are marked
   "covered by earlier approval".
3. **FX:** Finance maintains a USD/EUR to INR rate table; the rate used is locked on the request at submission.
   Which rate (RBI reference / bank / monthly company rate) is for Krishna to decide.
4. **Charges:** a line such as "Import duty and freight" counts toward the **total**, but is not treated as a separate item for the
   largest-item test, unless you want charges treated as items. (The new design shows such a charge as a line item.)

## Gaps in the deck that still need a decision

- **No Board band for BU, Procurement and Marketing Capex.** A very large purchase there stops at the CEO. Confirm this is intended.
- **Engineering above ₹50L (slides 7 and 17):** deck shows recommender = Functional SPOC; the middle band uses EGOs. Proposed: EGOs → CPO. One rule row.

## Design additions

- **Absence cover.** Each position has a primary holder and one or more alternates, with optional "away from – to" dates.
  A step is assigned to the position; every active holder can see it and the first to act completes it. While the primary is
  away the alternate is notified. An admin can reassign a pending step. Holders can also set their own away dates and alternate from the user menu.
- **Split-purchase check.** On submit (and shown to approvers and FC), look for other requests from the same requester, or the
  same department and expense head, with the same vendor or item/BOM, within a window (setting; start at 90 days). If their
  combined INR amount crosses a limit that each one stays under, show a "possible split purchase" flag with the linked
  requests. Flag only at first; a switch can later route on the combined amount.
- **Org lists.** Business units, functions and departments are master lists. Each user in User access gets: department
  (IT CXO rule), BU/function (SPOC and BU Head), and the expense heads they may raise.

## Still open

- Confirm the proposed handling of the awkward rework cases above (first step, joint step, route change).
- FX rate source and who maintains it (Krishna).
- Name and holder of the Board-resolution uploader role.
- Lists of departments and their CXOs; BUs and functions and their SPOCs.
- Split-purchase: matching keys and window, and whether to escalate on the combined amount.
- Absence cover: can an alternate always act, or only while the primary is marked away?
- Where the legacy CDO-after-CFO step sits when its switch is on (proposed: right after CFO).
- Who can see which requests: requesters their own; position holders requests where they have a step (done, current or coming up);
  the CEO, CFO, FC and Super Admins all. Today a CFO only sees requests sitting at their own stage, so this rule changes.

## Check later

- **Zoho:** (a) the portal skips Finance today when every item is in Zoho; under the DoA the FC reviews every Capex request, so
  that rule is dropped for DoA requests; confirm. (b) Slide 18 says Zoho or another tool will be explored for online approvals;
  confirm the portal is the approval tool for the pilot.
- **Boundaries** are "below" for now (decision 1); revisit after the pilot.
- Opex rows (slides 6–12), Sales order/RFP/quote approvals (slide 5), contracts and IP (slides 13–15) are not in scope.

## Decisions on the open items (22 Dec 2026)
- **Logo:** supplied. `public/brand/qnu-logo.png` (dark text, for emails and light pages) and `public/brand/qnu-logo-on-dark.png` (arrow and tagline only; the Q, N and U letters are white, so on a transparent PNG they show only on dark backgrounds). Emails use the PNG, not WebP.
- **FX rate source (Krishna):** later. Until then amounts in USD/EUR cannot be routed; the form asks for the INR equivalent or blocks submission.
- **Board resolution uploader:** a new role (position `BOARD_RESOLUTION_UPLOADER`), assigned in User access like the other positions.
- **Departments, BUs and functions:** only the BUs and functions in the DoA deck. No extra lists for now.
- **Who sees which requests:** apply the platform's existing role-based access rules and keep what each role can see today.
- **Self-approval:** there is no self-approval. A person never approves their own request; if they also hold a later step, that step goes to their alternate or the next holder (engine change pending).
