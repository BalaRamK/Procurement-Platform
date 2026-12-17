export const SUBJECT_PREFIX = "From Procurement Platform | ";

export const EMAIL_TEMPLATE_FIELDS = [
  { key: "requesterName", label: "Requester name" },
  { key: "requesterEmail", label: "Requester email" },
  { key: "ticketId", label: "Request ID" },
  { key: "ticketTitle", label: "Request title" },
  { key: "status", label: "Status" },
  { key: "currentStage", label: "Current stage" },
  { key: "nextStage", label: "Next stage" },
  { key: "department", label: "Department" },
  { key: "teamName", label: "Team" },
  { key: "priority", label: "Priority" },
  { key: "needByDate", label: "Need by date" },
  { key: "estimatedCost", label: "Estimated cost" },
  { key: "description", label: "Description" },
  { key: "rejectionRemarks", label: "Rejection remarks" },
  { key: "quoteRemarks", label: "Alternate quote remarks" },
  { key: "actionBy", label: "Action by" },
  { key: "approverPosition", label: "Approver position" },
  { key: "approverName", label: "Approver name" },
  { key: "commentSnippet", label: "Comment snippet" },
  { key: "commentText", label: "Full comment text" },
  { key: "mentionedBy", label: "Mentioned by" },
  { key: "requestUrl", label: "Request URL" },
] as const;

export const EMAIL_TEMPLATE_TRIGGER_OPTIONS = [
  { value: "request_created", label: "Request created" },
  { value: "request_submitted_to_l1", label: "Request submitted to L1" },
  { value: "request_submitted_to_fh", label: "Request submitted to Department Head (L1 skipped)" },
  { value: "request_submitted_to_finance", label: "Request submitted to Finance Approval (L1 and Department Head skipped)" },
  { value: "request_submitted_production_preview", label: "Request submitted (Procurement Team preview, no Department Head step)" },
  { value: "l1_approved_moved_to_fh", label: "L1 approved and moved to Department Head" },
  { value: "fh_approved_moved_to_finance", label: "Department Head approved and moved to Finance Approval" },
  { value: "finance_approved_moved_to_cfo", label: "Finance approved and moved to CFO" },
  { value: "fh_approved_moved_to_cfo", label: "Department Head approved and moved to CFO" },
  { value: "cfo_approved_moved_to_cdo", label: "CFO approved and moved to CDO" },
  { value: "cdo_approved_moved_to_production", label: "CDO approved and moved to Production" },
  { value: "request_approval_update", label: "Requester approval update" },
  { value: "production_marked_order_placed", label: "Procurement Team marked order placed" },
  { value: "production_marked_delivered", label: "Procurement Team marked delivered" },
  { value: "requester_confirmed_receipt", label: "Requester confirmed receipt" },
  { value: "request_rejected", label: "Request rejected" },
  { value: "pending_fh_reminder", label: "Pending FH reminder" },
  { value: "pending_l1_reminder", label: "Pending L1 reminder" },
  { value: "pending_cfo_reminder", label: "Pending CFO reminder" },
  { value: "pending_cdo_reminder", label: "Pending CDO reminder" },
  { value: "request_auto_closed", label: "Request auto closed" },
  { value: "comment_mention", label: "Comment @mention" },
  { value: "urgent_ticket_reminder", label: "Urgent ticket reminder" },
  { value: "finance_requested_alternate_quote", label: "Finance requested an alternate quote" },
  { value: "production_submitted_alternate_quote", label: "Procurement Team submitted an alternate quote" },
  { value: "fh_approved_production_preview", label: "Department Head approved (Procurement Team preview)" },
] as const;

export type TemplateSeed = {
  name: string;
  trigger: string;
  subjectTemplate: string;
  bodyTemplate: string;
  timeline?: "immediate" | "after_24h" | "after_48h" | "custom";
  delayMinutes?: number | null;
  extraRecipients?: string | null;
  enabled?: boolean;
};

function prefixedSubject(subject: string) {
  return subject.startsWith(SUBJECT_PREFIX) ? subject : `${SUBJECT_PREFIX}${subject}`;
}

function standardBody(summary: string, actionLine: string, includeRemarks = false) {
  return [
    "Hello,",
    "",
    "This is an automated Procurement Platform update for the request below.",
    "",
    summary,
    "",
    actionLine,
    "",
    "Use the request link to review the ticket, check the latest workflow stage, and add any clarification comments if needed.",
    "",
    "Request details:",
    "Request ID: {{ticketId}}",
    "Title: {{ticketTitle}}",
    "Requester: {{requesterName}}",
    "Department: {{department}}",
    "Team: {{teamName}}",
    "Priority: {{priority}}",
    "Need by date: {{needByDate}}",
    "Estimated cost: {{estimatedCost}}",
    "Current stage: {{currentStage}}",
    "Next stage: {{nextStage}}",
    "Action by: {{actionBy}}",
    "Next owner: {{approverName}}",
    includeRemarks ? "Rejection remarks: {{rejectionRemarks}}" : "",
    "",
    "Open request: {{requestUrl}}",
    "",
    "Please do not reply to this automated email. Continue the conversation in Procurement Platform so the audit trail remains complete.",
  ]
    .filter(Boolean)
    .join("\n");
}

export const DEFAULT_EMAIL_TEMPLATES: TemplateSeed[] = [
  {
    name: "Request created",
    trigger: "request_created",
    subjectTemplate: prefixedSubject("Request {{ticketId}} created"),
    bodyTemplate: standardBody(
      "A new procurement request has been created in draft status.",
      "Review the request details in Procurement Platform and submit it when the request is ready for the approval workflow."
    ),
  },
  {
    name: "Request submitted to L1",
    trigger: "request_submitted_to_l1",
    subjectTemplate: prefixedSubject("Approval required: {{ticketId}} submitted to L1 Approver"),
    bodyTemplate: standardBody(
      "A procurement request has been submitted and is now waiting for L1 approval.",
      "Please review the item, cost, need-by date, and supporting details in Procurement Platform, then approve or reject the request."
    ),
  },
  {
    name: "Request submitted to Department Head",
    trigger: "request_submitted_to_fh",
    subjectTemplate: prefixedSubject("Approval required: {{ticketId}} submitted to Department Head"),
    bodyTemplate: standardBody(
      "A procurement request has been submitted and goes directly to the Department Head, because L1 approval is skipped for this team.",
      "Please review the item, cost, need-by date, and supporting details in Procurement Platform, then approve or reject the request."
    ),
  },
  {
    name: "Request submitted to Finance Approval",
    trigger: "request_submitted_to_finance",
    subjectTemplate: prefixedSubject("Approval required: {{ticketId}} submitted to Finance Approval"),
    bodyTemplate: standardBody(
      "A procurement request has been submitted and goes directly to Finance Approval, because L1 and Department Head approval are not part of this team's flow.",
      "Please review budget, commercial impact, and purchase feasibility in Procurement Platform, then approve or reject the request. Approval moves it to the CFO."
    ),
  },
  {
    name: "Request submitted (Procurement Team preview)",
    trigger: "request_submitted_production_preview",
    subjectTemplate: prefixedSubject("Preview: {{ticketId}} submitted for approval"),
    bodyTemplate: standardBody(
      "A new procurement request has been submitted. It goes through Finance, CFO and CDO approval and has not been assigned to the Procurement Team yet.",
      "This is an early, read-only preview so you can plan ahead. No action is needed until the request reaches Assigned to Production."
    ),
  },
  {
    name: "L1 approved and moved to Department Head",
    trigger: "l1_approved_moved_to_fh",
    subjectTemplate: prefixedSubject("Approval required: {{ticketId}} moved to Department Head"),
    bodyTemplate: standardBody(
      "The L1 approver has approved this procurement request.",
      "The request is now awaiting Department Head review for business need, team ownership, and priority."
    ),
  },
  {
    name: "Department Head approved and moved to Finance Approval",
    trigger: "fh_approved_moved_to_finance",
    subjectTemplate: prefixedSubject("Approval required: {{ticketId}} moved to Finance Approval"),
    bodyTemplate: standardBody(
      "The Department Head has approved this procurement request, and at least one item is missing or unknown in Zoho inventory.",
      "The request is now awaiting Finance Approval to review budget, commercial impact, and purchase feasibility before it moves to CFO."
    ),
  },
  {
    name: "Finance approved and moved to CFO",
    trigger: "finance_approved_moved_to_cfo",
    subjectTemplate: prefixedSubject("Approval required: {{ticketId}} moved to CFO"),
    bodyTemplate: standardBody(
      "Finance Approval has reviewed and approved this procurement request.",
      "The request is now awaiting CFO approval for final finance review before it moves to CDO."
    ),
  },
  {
    name: "Department Head approved and moved to CFO",
    trigger: "fh_approved_moved_to_cfo",
    subjectTemplate: prefixedSubject("Approval required: {{ticketId}} moved to CFO"),
    bodyTemplate: standardBody(
      "The Department Head has approved this procurement request.",
      "The request is now awaiting Finance Team review for budget, cost, and commercial approval."
    ),
  },
  {
    name: "CFO approved and moved to CDO",
    trigger: "cfo_approved_moved_to_cdo",
    subjectTemplate: prefixedSubject("Approval required: {{ticketId}} moved to CDO"),
    bodyTemplate: standardBody(
      "The Finance Team has approved this procurement request.",
      "The request is now awaiting CDO approval before it can move to the Procurement Team for fulfillment."
    ),
  },
  {
    name: "CDO approved and moved to Procurement Team",
    trigger: "cdo_approved_moved_to_production",
    subjectTemplate: prefixedSubject("Action required: {{ticketId}} assigned to Procurement Team"),
    bodyTemplate: standardBody(
      "The CDO has given final approval for this procurement request.",
      "The request is now assigned to the Procurement Team. Please begin sourcing or purchase processing and mark the order as placed once the order is confirmed."
    ),
  },
  {
    name: "Requester approval update",
    trigger: "request_approval_update",
    subjectTemplate: prefixedSubject("Request {{ticketId}} approved at {{currentStage}}"),
    bodyTemplate: standardBody(
      "An approval action has been completed on your procurement request.",
      "The request has moved to the next workflow stage. You can open the request to review the approval history, current owner, and any comments."
    ),
  },
  {
    name: "Procurement Team marked order placed",
    trigger: "production_marked_order_placed",
    subjectTemplate: prefixedSubject("Order placed: {{ticketId}}"),
    bodyTemplate: standardBody(
      "The Procurement Team has placed the order for this request.",
      "You can track the ticket in Procurement Platform while the order is being fulfilled. No requester action is required until the request is marked as delivered."
    ),
  },
  {
    name: "Procurement Team marked delivered",
    trigger: "production_marked_delivered",
    subjectTemplate: prefixedSubject("Delivered: {{ticketId}} has been marked as delivered"),
    bodyTemplate: standardBody(
      "The Procurement Team has marked this procurement request as delivered to the requester.",
      "Please verify the delivered item or service. If everything is correct, confirm receipt in Procurement Platform so the ticket can be closed."
    ),
  },
  {
    name: "Requester confirmed receipt",
    trigger: "requester_confirmed_receipt",
    subjectTemplate: prefixedSubject("Receipt confirmed: {{ticketId}}"),
    bodyTemplate: standardBody(
      "The requester has confirmed receipt of the requested item or service.",
      "The procurement ticket is now closed. No further action is required unless follow-up is needed in Procurement Platform."
    ),
  },
  {
    name: "Request rejected",
    trigger: "request_rejected",
    subjectTemplate: prefixedSubject("Request {{ticketId}} was rejected"),
    bodyTemplate: standardBody(
      "This procurement request has been rejected during the approval workflow.",
      "Please review the rejection remarks in Procurement Platform, make any required changes, and create or resubmit the request as appropriate.",
      true
    ),
  },
  {
    name: "Pending FH reminder",
    trigger: "pending_fh_reminder",
    subjectTemplate: prefixedSubject("Reminder: {{ticketId}} is pending Department Head approval"),
    bodyTemplate: standardBody(
      "This procurement request is still pending Department Head approval.",
      "Please open the request in Procurement Platform and take action so the procurement workflow can continue."
    ),
  },
  {
    name: "Pending L1 reminder",
    trigger: "pending_l1_reminder",
    subjectTemplate: prefixedSubject("Reminder: {{ticketId}} is pending L1 approval"),
    bodyTemplate: standardBody(
      "This procurement request is still pending L1 approval.",
      "Please open the request in Procurement Platform and take action so the procurement workflow can continue."
    ),
  },
  {
    name: "Pending CFO reminder",
    trigger: "pending_cfo_reminder",
    subjectTemplate: prefixedSubject("Reminder: {{ticketId}} is pending CFO approval"),
    bodyTemplate: standardBody(
      "This procurement request is still pending Finance Team approval.",
      "Please open the request in Procurement Platform and review the commercial details so the workflow can continue."
    ),
  },
  {
    name: "Pending CDO reminder",
    trigger: "pending_cdo_reminder",
    subjectTemplate: prefixedSubject("Reminder: {{ticketId}} is pending CDO approval"),
    bodyTemplate: standardBody(
      "This procurement request is still pending CDO approval.",
      "Please open the request in Procurement Platform and take final approval action so the Procurement Team can begin fulfillment."
    ),
  },
  {
    name: "Urgent ticket reminder",
    trigger: "urgent_ticket_reminder",
    subjectTemplate: prefixedSubject("Urgent action required: {{ticketId}} is awaiting {{currentStage}}"),
    bodyTemplate: standardBody(
      "This urgent procurement request has remained pending for 48 hours at its current workflow stage.",
      "Please review and act on the request as soon as possible. A reminder will continue every 48 hours while the urgent request remains pending."
    ),
  },
  {
    name: "Request auto closed",
    trigger: "request_auto_closed",
    subjectTemplate: prefixedSubject("Request {{ticketId}} was auto closed"),
    bodyTemplate: standardBody(
      "This procurement request was automatically closed after delivery because receipt confirmation was not recorded within the configured window.",
      "If the closure needs attention, open the ticket in Procurement Platform and contact the Procurement Team."
    ),
  },
  {
    name: "Finance requested an alternate quote",
    trigger: "finance_requested_alternate_quote",
    subjectTemplate: prefixedSubject("Action required: alternate quote needed for {{ticketId}}"),
    bodyTemplate: standardBody(
      "Finance Approval has requested an alternate quote for this procurement request. The request remains at Finance Approval while this is in progress.",
      "Please review the item details, upload the alternate quote(s) as attachments in Procurement Platform, and mark the alternate quote as submitted once done."
    ),
  },
  {
    name: "Procurement Team submitted an alternate quote",
    trigger: "production_submitted_alternate_quote",
    subjectTemplate: prefixedSubject("Alternate quote ready for review: {{ticketId}}"),
    bodyTemplate: [
      "Hello,",
      "",
      "This is an automated Procurement Platform update for the request below.",
      "",
      "The Procurement Team has uploaded an alternate quote and marked it as submitted.",
      "",
      "Please review the attached quote(s) in Procurement Platform, then approve or reject the request.",
      "",
      "Notes from Procurement Team: {{quoteRemarks}}",
      "",
      "Request details:",
      "Request ID: {{ticketId}}",
      "Title: {{ticketTitle}}",
      "Requester: {{requesterName}}",
      "Department: {{department}}",
      "Team: {{teamName}}",
      "Priority: {{priority}}",
      "Need by date: {{needByDate}}",
      "Estimated cost: {{estimatedCost}}",
      "Current stage: {{currentStage}}",
      "",
      "Open request: {{requestUrl}}",
      "",
      "Please do not reply to this automated email. Continue the conversation in Procurement Platform so the audit trail remains complete.",
    ].join("\n"),
  },
  {
    name: "Department Head approved (Procurement Team preview)",
    trigger: "fh_approved_production_preview",
    subjectTemplate: prefixedSubject("Preview: {{ticketId}} approved by Department Head"),
    bodyTemplate: standardBody(
      "Department Head approval is complete for this procurement request. It has not been assigned to the Procurement Team yet and is still moving through Finance/CFO/CDO approval.",
      "This is an early, read-only preview so you can plan ahead. No action is needed until the request reaches Assigned to Production."
    ),
  },
  {
    name: "Comment mention",
    trigger: "comment_mention",
    subjectTemplate: prefixedSubject("You were mentioned on request {{ticketId}}"),
    bodyTemplate: [
      "Hello,",
      "",
      "{{mentionedBy}} mentioned you in a comment on this procurement request.",
      "",
      "Comment:",
      "{{commentText}}",
      "",
      "Please open the request in Procurement Platform to review the full conversation and respond in the ticket if needed.",
      "",
      "Request details:",
      "Request ID: {{ticketId}}",
      "Title: {{ticketTitle}}",
      "Requester: {{requesterName}}",
      "Department: {{department}}",
      "Team: {{teamName}}",
      "Priority: {{priority}}",
      "Need by date: {{needByDate}}",
      "Estimated cost: {{estimatedCost}}",
      "Current stage: {{currentStage}}",
      "Next stage: {{nextStage}}",
      "Action by: {{actionBy}}",
      "Next owner: {{approverName}}",
      "",
      "Open request: {{requestUrl}}",
      "",
      "Please do not reply to this automated email. Continue the conversation in Procurement Platform so the audit trail remains complete.",
    ].join("\n"),
  },
];
