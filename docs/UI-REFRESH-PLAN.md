# Platform Refresh – design review and plan for the new version

Source: `Procurement Platform Refresh.html`, a board of 14 screens. Read as text (structure, tokens, copy); it was not
opened as a page, so this review does not cover pixel-level look.

**Status of the board: a design reference, not a screen-by-screen specification.** We take its design language, layout ideas and
components and apply them to every page of the new version, including pages the board does not show. The new version is
built only in the separate test environment (see `docs/DOA-PLAN.md`); the live site keeps today's look until cutover.

## Decisions

| # | Question | Decision |
|---|---|---|
| 1 | Is v2 the target? | A reference. Plan the other pages and screens in the same design language |
| 2 | Dark theme | **Light only** |
| 3 | "Request changes" | Replaced by **Reject and redo details**: the request goes back to the requester and, after the edit, back one step. **Reject** closes the whole request (details in `docs/DOA-PLAN.md`, decision 4) |
| 4 | AI "describe first" drafting | **Not now** (out of scope; no quotes sent to an AI service) |
| 5 | Production status stages | Keep the sheet's own statuses; do not add the board's example stages |
| 6 | Sidebar versus top bar | Evaluate the top bar and consolidate pages (see below) |
| 7 | Who sees Insights | Super Admins always, plus any users a Super Admin grants it to (a checkbox in User access, like Production Status) |
| 8 | New approvers (CEO, CTO, CPO and so on) | Use the portal directly with Inbox, Requests and (if granted) Insights, plus three small additions that are not top-level pages: **New request** shown by permission rather than role, **Away / backup approver** in the user menu, and the **Legal** and **Board upload** actions on the request page |
| 9 | Rework rule | Superseded by decision 3 and `docs/DOA-PLAN.md` decision 4: reject and redo goes back one step (restarts only if the edit changes the route) |

## The board

| # | Screen | Use as reference for |
|---|---|---|
| 1 | QNu design language | Tokens, type, statuses, buttons |
| 2 | Sidebar component | Being replaced by the top bar |
| 3–5 | Requester dashboard, Request detail (approver), New request form | Earlier exploration |
| 6 | v2 Approval inbox (split view) | Inbox with list + detail, keyboard shortcuts |
| 7 | v2 Requests pipeline (board) | Optional board view |
| 8 | v2 New request, describe first | Layout of the draft/review step only (no AI drafting) |
| 9 | v2 Approve on mobile | Mobile approval flow |
| 10 | v2 Request detail | Route strip, tabs, comments, files |
| 11–14 | v2 Inventory, Production status, Insights, Admin | Look and layout for those pages |

## Design language

- **Colour:** Void `#050404` (text, headings, dark surfaces), Ember `#F76641` (primary action), Ember text `#B8360F` (links, tabs
  on light, focus ring), Ember tint `#FFEDE6` (selected), Mist `#EDEEF2` (page background), Surface `#FFFFFF`, Muted `#566074`.
  Also used: success `#17663A`, danger `#B42318`, warning `#8A5300`, link blue `#1E4FBF`.
- **Type:** DM Sans (page title 34, section 20), Inter 14/20 for forms and tables, JetBrains Mono for request IDs. Dense UI (12.5–14px).
- **Shape:** 6px corners, flat, 1px borders, almost no shadow. Buttons 40px (36px compact): Ember fill with Void text for primary,
  white with red text for reject, outlined for secondary. Focus ring 2px `#B8360F`, offset 2px.
- **Numbers and dates:** Indian grouping (`₹4,82,000`). Statuses: Draft, Pending approval, In fulfilment, Delivered, Confirmed, Rejected.
- Contrast is fine for the main pairs (Void on Ember about 6.8:1, Ember text on white about 5.9:1, Muted on white about 6.3:1).
  The grey `#8A91A0` is about 3.2:1 on white: placeholders and disabled text only.

## Navigation: top bar and page consolidation

### Today
Sixteen page routes. The left sidebar offers 11 links (Dashboard, Pending queue, New request, Search Inventory, Production Status,
User access, Add user, Reports & SLA, Emails & delivery, Request options, Approval routing). Five separate layout files each build
the page shell again (dashboard, requests, admin, inventory, production status). Three older dashboard components and one older
top-bar component are no longer used.

### Proposed top bar (6 destinations, role-aware)

| Item | Who sees it | Contains | Replaces |
|---|---|---|---|
| **Inbox** (with count) | Everyone | Views: Needs my approval, Waiting on others, To receive, Drafts, All mine | Dashboard, Pending queue and the three role dashboards |
| **Requests** | Everyone | List (board optional), filters, request detail, edit | Request lists inside dashboards |
| **Production** | Production role; users with the Production Status checkbox | Tabs: Orders (today's Production queue) and Status (the sheet dashboard) | Production dashboard + Production Status |
| **Inventory** | Everyone | Item and bulk search | Search Inventory |
| **Insights** | Super Admins, plus users a Super Admin grants access to | Reports, approval time vs SLA target, open tickets report | Reports & SLA |
| **Admin** | Super Admin | Tabs below | Six admin pages |

Always visible in the bar: global search, notification bell, user menu. **New request** shows for anyone allowed to raise
requests (anyone with allowed expense heads), not by role, because recommenders such as the IT Manager, Admin Manager and CMO
also raise requests. The user menu holds **Away / backup approver** (set your own away dates and alternate). On a phone the bar
collapses to a menu.

### Admin tabs
Users and roles (add and edit open in a panel) · **Approver positions** (DoA: holders, alternates, absence) · **Approval rules and limits**
(DoA: thresholds, expense-head switches, rules, FX rates) · Request options (projects, charge codes) · Emails (templates + delivery) ·
Integrations (Production sheet connection and sync, Zoho sync) · Legacy routing (skip L1, Advanced Procurement flow; retired after cutover).

### Consolidation summary

| Change | Effect |
|---|---|
| Dashboard + Pending queue + 3 role dashboards → one **Inbox** | Fewer pages; the same queue for every role |
| Five layouts → **one shared shell** | One place for the nav, permissions and notices |
| Six admin pages → one **Admin** with tabs | Settings found in one place |
| Production dashboard + Production status → **Production** | One home for production work |
| Reports & SLA → **Insights** | Matches the board |
| Remove unused dashboard and top-bar components, theme switcher | Less code to restyle |
| Light theme only | Theme switch removed; the dark-mode classes in 50 files stop applying and can be cleaned up gradually |
| Active-role switcher | Not needed for DoA requests (steps belong to people); kept while old requests are still open |
| Per-user page access | The Production Status checkbox becomes a short list of page-access options per user (Production Status, Insights, room for more), set in User access; existing Production Status grants carry over |

## Where the board and the DoA disagree (the board predates the DoA)

- Route strips show the old L1 → Dept head → Finance → CFO / CDO route. They must be built from each request's DoA steps
  (variable length, Legal, joint "CFO + CEO", "Pending Board approval").
- The board shows CFO and CDO in parallel; the DoA joint step is CFO + CEO. The route component supports any joint group.
- "Route depends on the estimated total" becomes: depends on expense head, budget status and each item.
- Insights shows fixed levels; it must read the levels from positions and steps.
- Admin needs positions, thresholds, rules, FX rates, absence cover and department CXOs.

## New in the board and still planned

1. Inbox with split view, saved filters and keyboard shortcuts.
2. Mobile approve flow.
3. Board view with "stuck over N days" (optional).
4. Two decline actions on the request page: **Reject** (whole request) and **Reject and redo details** (back one step).
5. SLA targets per approval level.
6. Command palette (Ctrl K) (later).

## How to build it

1. **Foundation.** Design tokens as CSS variables; self-host DM Sans, Inter and JetBrains Mono (the board carries them; licence SIL OFL).
   Self-hosting avoids build-time font downloads, which do not work behind the VM proxy. A switch on the test site maps today's shared
   classes (card, buttons, inputs, tables, nav) to the new look, so existing pages re-skin straight away and are refined later.
2. **Shell.** One shared layout with the top bar, user menu, bell and search.
3. **Component kit.** Button, input, select, status badge, table, tabs, data-driven route strip, split view, KPI tile, toast,
   empty state, multi-select (already built for Production status).
4. **Screens in DoA order:** New request form → Request detail → Inbox → mobile approve → Admin tabs (DoA settings first) →
   Requests board, Inventory, Production, Insights.
5. **Checks:** visual review against the board, keyboard use and focus, contrast, narrow screens, number formats.

## Priorities

- **Must for the pilot:** foundation + shell, new request form with DoA fields, request detail with dynamic route, Inbox, Admin
  tabs for the DoA settings.
- **Should:** mobile approve, Insights with SLA targets, Production and Inventory restyle, requests board.
- **Later:** command palette, saved filters, "stuck" alerts.
- **Not now:** AI drafting.

## Open questions

1. Who can see which requests in **Requests**? Proposed: requesters see their own; position holders see requests where they have a
   step (done, current or coming up); the CEO, CFO, FC and Super Admins see all. Confirm or change.
