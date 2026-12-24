# Helping people find things

Research done 23 December 2026 across other products and usability studies, compared with the new version's code.
The problems marked **confirmed** were checked in the code; the rest come from reading it.

**Update:** the five problems in part 1 are now fixed (not yet committed). The full plan is in [PRODUCT-PLAN.md](PRODUCT-PLAN.md).

Effort: S is small, M is medium.

## 1. Fix what is broken

| # | Problem | Fix | Effort |
|---|---|---|---|
| 1 | **No search box between 1024 and 1279 px wide** (many small laptops). Ctrl K also blocks the browser's own shortcut there and does nothing. *Confirmed.* | Show search at every width. | S |
| 2 | **"Waiting for" days are wrong.** They count from the last change of any kind, so an urgent reminder or a reassignment resets them, and late requests may never turn red. *Confirmed.* | Count from when the current step started. | S to M |
| 3 | **Lists stop silently at 100** (Inbox, and Requests on a phone), and the board hides closed and rejected requests without saying so. *Confirmed.* | Say "100 of N" with a way to see more; link to closed requests from the board. | S |
| 4 | **New request can bounce you to the list** with no reason, when your active role is not Requester. *Confirmed.* | Offer to switch role, or allow it. | S |
| 5 | **The away page promises an email that may not be sent.** If you have no alternate, nobody is told and you are not warned. | Name the alternate on the page; warn when there is none. | S |

## 2. Make things easier to find

| # | Change | Why | Effort |
|---|---|---|---|
| 6 | Search item names, suppliers and descriptions, words in any order. An exact request number opens the request. | People remember the item, not the title. | S to M |
| 7 | Every row says who has it: "With <name>, <position>, 3 days". | "Where is my request?" is answered without opening it. | M |
| 8 | "Sent back to you" stands apart from drafts, and counts in the Inbox number with deliveries to confirm. | Requesters are not told clearly when they must act. | S |
| 9 | One name per admin screen (menu, title and description), grouped as People, Approvals, Emails, Older requests. Drop Reports (it is the same as Insights). | Several menu names open a page called something else. | S |
| 10 | Empty screens say why and offer one next step. One line of help under Expense head, Budget and each limit. Clearer role names ("Finance Team" is shown for CFO). | Rare users do not know the terms. | S |

## 3. Later, if still needed

- Recently opened requests and suggestions as you type in the search box (M).
- Admins can set away dates for someone else (S).

## Not worth building at this size

A Ctrl K command menu, saved views, a column chooser, approving several at once (risky for spending), product tours,
a help centre, settings search.

## A question for the business

The new request form does **not** use the project names and charge codes that admins keep under "Request options";
only the old form does (*confirmed*). If new requests need them, that is a gap to close before going live.

## Where the ideas come from

The pages were read through a summarising fetch tool.

- Search: [Linear](https://linear.app/docs/search), [Stripe](https://docs.stripe.com/dashboard/search),
  [NN/g on search fields](https://www.nngroup.com/articles/magnifying-glass-icon/),
  [NN/g on hidden navigation](https://www.nngroup.com/articles/hamburger-menus/),
  [NN/g on shortcuts](https://www.nngroup.com/articles/ui-accelerators/)
- Lists and approvals: [Ramp](https://support.ramp.com/reviewing-reimbursements),
  [Zoho Procurement](https://www.zoho.com/procurement/help/purchase-requests/view-all-purchase-requests),
  [Tradogram](https://www.tradogram.com/feature-faqs/how-can-users-who-submit-requisitions-tell-where-their-requisition-was-sent-for-approval),
  [Jira Service Management](https://support.atlassian.com/jira-cloud-administration/docs/default-configurations-for-jira-service-management/)
- Settings, away dates and empty screens:
  [Zoho Expense](https://www.zoho.com/expense/help/my-settings/out-of-office-approver/),
  [ExpenseIn](https://docs.expensein.com/en/articles/8630773-set-out-of-office-on-behalf-of-an-approver),
  [Shopify](https://shopify.dev/docs/api/app-home/latest/patterns/compositions/empty-state),
  [NN/g on plain labels](https://www.nngroup.com/articles/category-names-suck/),
  [NN/g on tutorials](https://www.nngroup.com/articles/onboarding-tutorials/)

No usable official pages were found for Coupa or Zip.
