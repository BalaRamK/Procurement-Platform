"use client";
import { apiFetch } from "@/lib/base-path";

import { useState, useCallback, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import type { TeamName, CostCurrency, Priority } from "@/types/db";
import { PageHeader } from "@/components/layout/PageHeader";
import { parseBulkUploadRows } from "@/lib/bulk-upload";
import { getBulkTemplateRows } from "@/lib/bulk-template";

const TEAMS: { value: TeamName; label: string }[] = [
  { value: "INNOVATION", label: "Innovation" },
  { value: "ENGINEERING", label: "Engineering" },
  { value: "SALES", label: "Sales" },
  { value: "DEPLOYMENT", label: "Deployment" },
  { value: "ADVANCED_PROCUREMENT", label: "Advanced Procurement" },
];

const CURRENCIES: { value: CostCurrency; label: string }[] = [
  { value: "INR", label: "INR" },
  { value: "USD", label: "$" },
  { value: "EUR", label: "Euro" },
];

const PRIORITIES: { value: Priority; label: string }[] = [
  { value: "LOW", label: "Low" },
  { value: "MEDIUM", label: "Medium" },
  { value: "HIGH", label: "High" },
  { value: "URGENT", label: "Urgent" },
];

async function downloadBulkTemplate() {
  const XLSX = await import("xlsx");
  const worksheet = XLSX.utils.aoa_to_sheet(getBulkTemplateRows());
  worksheet["!cols"] = [
    { wch: 8 },
    { wch: 26 },
    { wch: 18 },
    { wch: 14 },
    { wch: 10 },
    { wch: 42 },
    { wch: 20 },
    { wch: 22 },
    { wch: 18 },
    { wch: 18 },
    { wch: 24 },
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Bulk Items Template");
  XLSX.writeFile(workbook, "procurement-bulk-items-template.xlsx");
}

/** Map flow steps by team (constant per team) */
const TEAM_FLOW_STEPS: Record<TeamName, string[]> = {
  INNOVATION: ["Requester", "L1 Approver", "Department Head", "CFO", "CDO", "Production"],
  ENGINEERING: ["Requester", "L1 Approver", "Department Head", "CFO", "CDO", "Production"],
  SALES: ["Requester", "L1 Approver", "Department Head", "CFO", "CDO", "Production"],
  DEPLOYMENT: ["Requester", "L1 Approver", "Department Head", "CFO", "CDO", "Production"],
  // L1 and Department Head are skipped for this team; Finance always applies (see src/lib/team-flow.ts).
  ADVANCED_PROCUREMENT: ["Requester", "Finance Approval", "CFO", "CDO", "Production"],
};

type FlowAssignee = { id: string; name: string | null; email: string } | null;
type FlowAssignees = {
  functionalHead: FlowAssignee;
  l1Approver: FlowAssignee;
  l1Approvers: Exclude<FlowAssignee, null>[];
  financeApprover: FlowAssignee;
  cfo: FlowAssignee;
  cdo: FlowAssignee;
};

function SectionCard({
  title,
  description,
  action,
  className = "",
  children,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={`card overflow-hidden ${className}`}>
      <div className="card-header border-b border-white/20 px-6 py-4 dark:border-white/10">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {title}
            </h2>
            {description && (
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                {description}
              </p>
            )}
          </div>
          {action}
        </div>
      </div>
      <div className="p-6">{children}</div>
    </section>
  );
}

function FormField({
  label,
  required,
  hint,
  children,
  className = "",
  error,
  fieldId,
}: {
  label: string;
  required?: boolean;
  hint?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  error?: string;
  fieldId?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={fieldId} className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">
        {label}
        {required && <span className="text-red-500" aria-hidden="true"> *</span>}
        {required && <span className="sr-only"> (required)</span>}
      </label>
      {hint && <p className="mb-1.5 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
      {children}
      {error && (
        <p id={fieldId ? `${fieldId}-error` : undefined} className="mt-1 text-xs text-red-600 dark:text-red-400" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function SummaryStat({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "accent" | "warning" | "success";
}) {
  const toneClass =
    tone === "accent"
      ? "border-primary-200/70 bg-primary-50/80 text-primary-700 dark:border-primary-500/30 dark:bg-primary-950/30 dark:text-primary-200"
      : tone === "warning"
        ? "border-amber-200/70 bg-amber-50/80 text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200"
        : tone === "success"
          ? "border-emerald-200/70 bg-emerald-50/80 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-950/30 dark:text-emerald-200"
          : "border-white/30 bg-white/35 text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-200";

  return (
    <div className={`rounded-2xl border px-4 py-3 shadow-[var(--glass-inner)] ${toneClass}`}>
      <div className="text-[11px] font-semibold uppercase tracking-[0.18em] opacity-70">
        {label}
      </div>
      <div className="mt-1 text-sm font-semibold">{value}</div>
    </div>
  );
}

type Props = {
  requesterName: string;
  requesterEmail: string;
  requesterTeam?: TeamName | null;
  canChooseTeam?: boolean;
  mode?: "create" | "edit";
  ticketId?: string;
  /** Editing a rejected request: saving also re-submits it for approval. */
  resubmit?: boolean;
  /** Why the request was rejected, shown above the form while correcting it. */
  rejectionNote?: { remarks: string; by: string };
  initialValues?: Partial<{
    title: string;
    description: string;
    requesterName: string;
    department: string;
    componentDescription: string;
    bomId: string;
    productId: string;
    itemName: string;
    brandNameCompany: string;
    preferredSupplier: string;
    countryOfOrigin: string;
    projectCustomer: string;
    needByDate: string;
    chargeCode: string;
    costCurrency: CostCurrency;
    estimatedCost: string;
    rate: string;
    unit: string;
    estimatedPODate: string;
    placeOfDelivery: string;
    quantity: string;
    dealName: string;
    teamName: TeamName;
    priority: Priority;
    l1ManagerId: string;
    lineItems: {
      slNo: number;
      componentName: string;
      bomId: string;
      costPerItem: number;
      quantity: number;
      itemDescription: string;
      manufacturer: string;
      preferredSupplier: string;
      countryOfOrigin: string;
      extraSpares: string;
      remarks: string;
      zohoAvailable?: boolean;
    }[];
  }>;
};

export function PurchaseRequestForm({
  requesterName,
  requesterEmail,
  requesterTeam = null,
  canChooseTeam = false,
  mode = "create",
  ticketId,
  resubmit = false,
  rejectionNote,
  initialValues,
}: Props) {
  const router = useRouter();
  const [title, setTitle] = useState(initialValues?.title ?? "");
  const [description, setDescription] = useState(initialValues?.description ?? "");
  const [requesterNameVal, setRequesterNameVal] = useState(initialValues?.requesterName ?? requesterName);
  const [department, setDepartment] = useState(initialValues?.department ?? "");
  const [componentDescription, setComponentDescription] = useState(initialValues?.componentDescription ?? "");
  const [bomId, setBomId] = useState(initialValues?.bomId ?? "");
  const [productId, setProductId] = useState(initialValues?.productId ?? "");
  const [itemName, setItemName] = useState(initialValues?.itemName ?? "");
  const [brandNameCompany, setBrandNameCompany] = useState(initialValues?.brandNameCompany ?? "");
  const [preferredSupplier, setPreferredSupplier] = useState(initialValues?.preferredSupplier ?? "");
  const [countryOfOrigin, setCountryOfOrigin] = useState(initialValues?.countryOfOrigin ?? "");
  const [projectCustomer, setProjectCustomer] = useState(initialValues?.projectCustomer ?? "");
  const [needByDate, setNeedByDate] = useState(initialValues?.needByDate ?? "");
  const [chargeCode, setChargeCode] = useState(initialValues?.chargeCode ?? "");
  const [costCurrency, setCostCurrency] = useState<CostCurrency>(initialValues?.costCurrency ?? "INR");
  const [estimatedCost, setEstimatedCost] = useState(initialValues?.estimatedCost ?? "");
  const [rate, setRate] = useState(initialValues?.rate ?? "");
  const [unit, setUnit] = useState(initialValues?.unit ?? "");
  const [estimatedPODate, setEstimatedPODate] = useState(initialValues?.estimatedPODate ?? "");
  const [placeOfDelivery, setPlaceOfDelivery] = useState(initialValues?.placeOfDelivery ?? "");
  const [quantity, setQuantity] = useState(initialValues?.quantity ?? "1");
  const [dealName, setDealName] = useState(initialValues?.dealName ?? "");
  const [dealId, setDealId] = useState("");
  const [attachments, setAttachments] = useState<File[]>([]);
  const [teamName, setTeamName] = useState<TeamName>(initialValues?.teamName ?? requesterTeam ?? "ENGINEERING");
  const [priority, setPriority] = useState<Priority>(initialValues?.priority ?? "MEDIUM");
  const [l1ManagerId, setL1ManagerId] = useState(initialValues?.l1ManagerId ?? "");
  const [zohoLocked, setZohoLocked] = useState(false);
  const [manualAddMode, setManualAddMode] = useState(false); // + Add Component: user enters details manually (not in Zoho)
  const [flowAssignees, setFlowAssignees] = useState<FlowAssignees | null>(null);
  const [projectNames, setProjectNames] = useState<string[]>([]);
  const [chargeCodesByTeam, setChargeCodesByTeam] = useState<Record<TeamName, string[]>>({
    INNOVATION: [],
    ENGINEERING: [],
    SALES: [],
    DEPLOYMENT: [],
    ADVANCED_PROCUREMENT: [],
  });
  const [loading, setLoading] = useState(false);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [lastLookupResponse, setLastLookupResponse] = useState<Record<string, unknown> | null>(null);
  const [itemMode, setItemMode] = useState<"single" | "bulk">(initialValues?.lineItems?.length ? "bulk" : "single");
  const [bulkLineItems, setBulkLineItems] = useState<
    { slNo: number; componentName: string; bomId: string; costPerItem: number; quantity: number; itemDescription: string; manufacturer: string; preferredSupplier: string; countryOfOrigin: string; extraSpares: string; remarks: string; zohoAvailable?: boolean }[]
  >(initialValues?.lineItems ?? []);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkModalRows, setBulkModalRows] = useState<typeof bulkLineItems>([]);
  const [bulkZohoChecking, setBulkZohoChecking] = useState(false);
  const [bulkUploadFileName, setBulkUploadFileName] = useState("");
  const [bulkUploadStatus, setBulkUploadStatus] = useState("");
  const [componentSuggestions, setComponentSuggestions] = useState<Array<{ id: string; name: string | null; sku: string | null; rate: number | null; unit: string | null }>>([]);
  const [componentSuggestionsOpen, setComponentSuggestionsOpen] = useState(false);
  const [componentSuggestionsLoading, setComponentSuggestionsLoading] = useState(false);
  const componentInputRef = useRef<HTMLDivElement>(null);

  const qtyNum = quantity ? Number(quantity) || 1 : 1;
  const isBulkReady = itemMode === "bulk" && bulkLineItems.length > 0;
  const bulkTotal = bulkLineItems.reduce((sum, li) => sum + li.costPerItem * li.quantity, 0);
  const effectiveEstimatedCost = isBulkReady
    ? Number(estimatedCost || bulkTotal)
    : rate
      ? Number(rate) * qtyNum
      : undefined;
  const validationCount = Object.keys(fieldErrors).length;
  const currentChargeCodes = chargeCodesByTeam[teamName] ?? [];

  useEffect(() => {
    let cancelled = false;
    apiFetch("/api/flow-assignees?team=" + encodeURIComponent(teamName))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) {
          setFlowAssignees(data);
          if (teamName === "ENGINEERING" && !l1ManagerId && data.l1Approvers?.length === 1) {
            setL1ManagerId(data.l1Approvers[0].id);
          }
        }
      })
      .catch(() => {
        if (!cancelled) setFlowAssignees(null);
      });
    return () => { cancelled = true; };
  }, [teamName, l1ManagerId]);

  const componentSearchQuery = (componentDescription || itemName || "").trim();
  useEffect(() => {
    if (itemMode !== "single" || componentSearchQuery.length < 2) {
      setComponentSuggestions([]);
      setComponentSuggestionsOpen(false);
      return;
    }
    const t = setTimeout(() => {
      setComponentSuggestionsLoading(true);
      apiFetch("/api/zoho/items/search?q=" + encodeURIComponent(componentSearchQuery))
        .then((res) => (res.ok ? res.json() : { items: [] }))
        .then((data: { items?: Array<{ id: string; name: string | null; sku: string | null; rate: number | null; unit: string | null }> }) => {
          setComponentSuggestions(data.items ?? []);
          setComponentSuggestionsOpen(true);
        })
        .catch(() => setComponentSuggestions([]))
        .finally(() => setComponentSuggestionsLoading(false));
    }, 300);
    return () => clearTimeout(t);
  }, [itemMode, componentSearchQuery]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (componentInputRef.current && !componentInputRef.current.contains(e.target as Node)) {
        setComponentSuggestionsOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiFetch("/api/request-options")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        if (data?.projectNames) setProjectNames(data.projectNames);
        if (data?.chargeCodesByTeam) setChargeCodesByTeam(data.chargeCodesByTeam);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const lookupSku = useCallback(async (sku: string) => {
    if (!sku.trim()) return;
    setLookupError("");
    setLookupLoading(true);
    setLastLookupResponse(null);
    try {
      const res = await apiFetch("/api/zoho/items?sku=" + encodeURIComponent(sku.trim()) + "&debug=1");
      const data = (await res.json()) as Record<string, unknown>;
      setLastLookupResponse(data);
      if (!res.ok) {
        const msg = (data.message as string) ?? (data.error as string) ?? "Lookup failed";
        const code = data.code as string | undefined;
        setLookupError(res.status === 401 && code === "SESSION_REQUIRED" ? "Please sign in to use Zoho lookup. Sign out and sign in again if the problem continues." : msg);
        return;
      }
      if (data.found) {
        const componentName = ((data.componentName as string | null) ?? (data.name as string | null) ?? "").trim();
        const zohoItemName = ((data.itemName as string | null) ?? componentName).trim();
        const sku = ((data.sku as string | null) ?? "").trim();
        setComponentDescription(componentName);
        setItemName(zohoItemName || componentName);
        setBomId(sku);
        setProductId("");
        setRate(data.rate != null ? String(data.rate) : "");
        setUnit((data.unit as string) ?? "");
        setDescription((data.description as string) ?? "");
        setZohoLocked(true);
      } else {
        setItemName("");
        setComponentDescription("");
        setBomId("");
        setProductId("");
        setRate("");
        setUnit("");
        setDescription("");
        setZohoLocked(false);
      }
    } catch {
      setLookupError("Network error");
    } finally {
      setLookupLoading(false);
    }
  }, []);

  const onBomBlur = () => {
    if (bomId.trim()) lookupSku(bomId.trim());
  };

  const displayCost = rate ? String(Number(rate) * qtyNum) : "";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const isBulk = isBulkReady;
    if (itemMode === "bulk" && bulkLineItems.length === 0) {
      setLookupError("Add at least one bulk item (upload Excel and add to request) before submitting.");
      return;
    }
    // Per-field validation
    const errors: Record<string, string> = {};
    if (!title.trim()) errors.title = "Title is required.";
    if (!requesterNameVal.trim()) errors.requesterName = "Requester name is required.";
    if (!department.trim()) errors.department = "Project is required.";
    if (teamName === "ENGINEERING" && !l1ManagerId) {
      errors.l1ManagerId = "L1 Manager is required for Engineering requests.";
    }
    if (isBulk) {
      const missingComponentRow = bulkLineItems.find((row) => !row.componentName.trim());
      if (missingComponentRow) {
        errors.bulkLineItems = `Bulk row ${missingComponentRow.slNo || bulkLineItems.indexOf(missingComponentRow) + 1} is missing component name.`;
      }
      const invalidRow = bulkLineItems.find((row) => row.costPerItem < 0 || row.quantity < 1);
      if (invalidRow) {
        errors.bulkLineItems = `Bulk row ${invalidRow.slNo || bulkLineItems.indexOf(invalidRow) + 1} has an invalid quantity or negative cost.`;
      }
    } else {
      if (!componentDescription.trim()) errors.componentDescription = "Component name is required.";
      const resolvedItemName = itemName.trim() || componentDescription.trim();
      if (!resolvedItemName) errors.itemName = "Item name is required.";
      if (!rate || !Number.isFinite(Number(rate)) || Number(rate) <= 0) errors.rate = "Cost per item must be greater than 0.";
      if (!quantity || Number(quantity) < 1) errors.quantity = "Quantity must be at least 1.";
      if (!description.trim()) errors.description = "Item description is required.";
    }
    if (isBulk && (!Number.isFinite(Number(estimatedCost || bulkTotal)) || Number(estimatedCost || bulkTotal) <= 0)) {
      errors.estimatedCost = "Estimated cost must be greater than 0.";
    }
    if (!needByDate) errors.needByDate = "Need by date is required.";
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      const firstId = Object.keys(errors)[0];
      document.getElementById(firstId)?.focus();
      return;
    }
    setFieldErrors({});
    setLoading(true);
    setLookupError("");
    setSubmitError("");
    try {
      const payload: Record<string, unknown> = {
        title: title || "Purchase Request",
        description: description || undefined,
        requesterName: requesterNameVal || requesterEmail,
        department: department || undefined,
        componentDescription: isBulk ? undefined : (componentDescription || undefined),
        bomId: isBulk ? undefined : (bomId || undefined),
        productId: productId || undefined,
        itemName: isBulk ? undefined : ((itemName || componentDescription) || undefined),
        brandNameCompany: isBulk ? undefined : (brandNameCompany || undefined),
        preferredSupplier: isBulk ? undefined : (preferredSupplier || undefined),
        countryOfOrigin: isBulk ? undefined : (countryOfOrigin || undefined),
        projectCustomer: projectCustomer || undefined,
        needByDate: needByDate || undefined,
        chargeCode: chargeCode || undefined,
        costCurrency,
        estimatedCost: effectiveEstimatedCost,
        rate: isBulk ? undefined : (rate ? Number(rate) : undefined),
        unit: unit || undefined,
        estimatedPODate: estimatedPODate || undefined,
        placeOfDelivery: placeOfDelivery || undefined,
        quantity: isBulk ? undefined : (quantity ? Number(quantity) : undefined),
        dealName: dealName || undefined,
        teamName,
        priority,
        l1ManagerId: teamName === "ENGINEERING" ? l1ManagerId : undefined,
      };
      if (isBulk) {
        payload.lineItems = bulkLineItems.map((li) => ({
          slNo: li.slNo,
          componentName: li.componentName || undefined,
          bomId: li.bomId || undefined,
          costPerItem: li.costPerItem,
          quantity: li.quantity,
          itemDescription: li.itemDescription || undefined,
          manufacturer: li.manufacturer || undefined,
          preferredSupplier: li.preferredSupplier || undefined,
          countryOfOrigin: li.countryOfOrigin || undefined,
          extraSpares: li.extraSpares || undefined,
          remarks: li.remarks || undefined,
          zohoAvailable: li.zohoAvailable,
        }));
      }
      const res = await apiFetch(mode === "edit" && ticketId ? `/api/requests/${ticketId}` : "/api/requests", {
        method: mode === "edit" ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          mode === "edit" ? { action: "update_draft", ...payload, resubmit: resubmit || undefined } : payload
        ),
      });
      if (!res.ok) {
        const errorPayload = (await res.json().catch(() => null)) as
          | {
              error?: string;
              details?: string | { formErrors?: string[]; fieldErrors?: Record<string, string[] | undefined> };
              message?: string;
            }
          | null;
        // Validation failures send zod's flattened errors as an object, not a string.
        let detailsText: string | undefined;
        if (typeof errorPayload?.details === "string") {
          detailsText = errorPayload.details;
        } else if (errorPayload?.details) {
          const { formErrors = [], fieldErrors: perField = {} } = errorPayload.details;
          const parts = [
            ...formErrors,
            ...Object.entries(perField).map(([field, msgs]) => `${field}: ${(msgs ?? []).join(", ")}`),
          ];
          detailsText = parts.length > 0 ? `Please check: ${parts.join("; ")}` : undefined;
        }
        throw new Error(
          detailsText ??
            errorPayload?.message ??
            errorPayload?.error ??
            `Failed to create request (HTTP ${res.status}).`
        );
      }
      const ticket = await res.json();
      if (attachments.length > 0 && ticket.id) {
        const formData = new FormData();
        attachments.forEach((file) => formData.append("files", file));
        const uploadRes = await apiFetch(`/api/requests/${ticket.id}/attachments`, {
          method: "POST",
          body: formData,
        });
        if (!uploadRes.ok) {
          const uploadError = (await uploadRes.json().catch(() => null)) as { error?: string } | null;
          throw new Error(uploadError?.error ?? "Request was created, but attachment upload failed.");
        }
      }
      router.push("/requests/" + ticket.id);
      router.refresh();
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : "Failed to create request. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-8">
      <PageHeader backHref="/dashboard" backLabel="Back to Dashboard" />

      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          {mode === "edit"
            ? resubmit
              ? "Edit and re-submit rejected request"
              : "Edit draft request"
            : "Please fill the details to raise a new Request"}
        </h1>
        {resubmit && (
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Update the details below. Saving sends the request back to the first approval stage.
          </p>
        )}
      </div>
      {rejectionNote && (
        <div role="note" className="rounded-2xl border border-rose-200 bg-rose-50/80 p-4 text-sm text-rose-900 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-100">
          <p className="font-semibold">
            Rejection reason{rejectionNote.by ? ` (${rejectionNote.by})` : ""}
          </p>
          <p className="mt-1 whitespace-pre-wrap leading-6">{rejectionNote.remarks}</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Request essentials */}
        <SectionCard
          title="Request essentials"
          description="Keep this section short. It drives routing and is required to start the request."
        >
          <div className="grid gap-6 md:grid-cols-2">
            <FormField
              label="Title"
              required
              fieldId="title"
              error={fieldErrors.title}
              hint="Use a short, clear summary of what you need."
            >
              <input
                id="title"
                type="text"
                value={title}
                onChange={(e) => { setTitle(e.target.value); if (fieldErrors.title) setFieldErrors((p) => ({ ...p, title: "" })); }}
                className={`input-base ${fieldErrors.title ? "border-red-400 focus:ring-red-400/30" : ""}`}
                placeholder="e.g. Office supplies Q1"
                aria-required="true"
                aria-invalid={!!fieldErrors.title}
                aria-describedby={fieldErrors.title ? "title-error" : undefined}
              />
            </FormField>
            <FormField label="Requester Name" required fieldId="requesterName" error={fieldErrors.requesterName}>
              <input
                id="requesterName"
                type="text"
                value={requesterNameVal}
                onChange={(e) => { setRequesterNameVal(e.target.value); if (fieldErrors.requesterName) setFieldErrors((p) => ({ ...p, requesterName: "" })); }}
                className={`input-base ${fieldErrors.requesterName ? "border-red-400 focus:ring-red-400/30" : ""}`}
                placeholder="Autofill"
                aria-required="true"
                aria-invalid={!!fieldErrors.requesterName}
                aria-describedby={fieldErrors.requesterName ? "requesterName-error" : undefined}
              />
            </FormField>
            <FormField
              label="Project"
              required
              fieldId="department"
              error={fieldErrors.department}
              hint="This should reflect the project or business owner for the request."
            >
              <input
                id="department"
                type="text"
                value={department}
                onChange={(e) => { setDepartment(e.target.value); if (fieldErrors.department) setFieldErrors((p) => ({ ...p, department: "" })); }}
                className={`input-base ${fieldErrors.department ? "border-red-400 focus:ring-red-400/30" : ""}`}
                placeholder="e.g. QKD3.0 R&D"
                aria-required="true"
                aria-invalid={!!fieldErrors.department}
                aria-describedby={fieldErrors.department ? "department-error" : undefined}
              />
            </FormField>
            <FormField
              label="Team"
              required
              hint={
                canChooseTeam
                  ? "This controls the approval route and charge code list."
                  : "Your assigned team controls the approval route for this request."
              }
            >
              <select
                value={teamName}
                onChange={(e) => {
                  const next = e.target.value as TeamName;
                  setTeamName(next);
                  if (next !== "ENGINEERING") {
                    setL1ManagerId("");
                    setFieldErrors((previous) => ({ ...previous, l1ManagerId: "" }));
                  }
                  const nextCodes = chargeCodesByTeam[next] ?? [];
                  if (chargeCode && nextCodes.length > 0 && !nextCodes.includes(chargeCode)) {
                    setChargeCode("");
                  }
                }}
                className="input-base"
                required
                disabled={!canChooseTeam}
              >
                {TEAMS.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </FormField>
            {teamName === "ENGINEERING" && (
              <FormField
                label="L1 Manager"
                required
                fieldId="l1ManagerId"
                error={fieldErrors.l1ManagerId}
                hint="Only active Engineering users with L1 Approver access are listed."
              >
                <select
                  id="l1ManagerId"
                  name="l1ManagerId"
                  value={l1ManagerId}
                  onChange={(event) => {
                    setL1ManagerId(event.target.value);
                    if (fieldErrors.l1ManagerId) {
                      setFieldErrors((previous) => ({ ...previous, l1ManagerId: "" }));
                    }
                  }}
                  className={`input-base ${fieldErrors.l1ManagerId ? "border-red-400 focus:ring-red-400/30" : ""}`}
                  required
                  aria-invalid={!!fieldErrors.l1ManagerId}
                  aria-describedby={fieldErrors.l1ManagerId ? "l1ManagerId-error" : undefined}
                >
                  <option value="">Select L1 Manager</option>
                  {(flowAssignees?.l1Approvers ?? []).map((approver) => (
                    <option key={approver.id} value={approver.id}>
                      {approver.name ? `${approver.name} (${approver.email})` : approver.email}
                    </option>
                  ))}
                </select>
              </FormField>
            )}
            <FormField label="Priority" hint="Used only to signal urgency, not to bypass approvals.">
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
                className="input-base"
              >
                {PRIORITIES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField
              label="Place of Delivery"
              className="md:col-span-2"
              hint="Include city, state, and country when possible."
            >
              <input
                type="text"
                value={placeOfDelivery}
                onChange={(e) => setPlaceOfDelivery(e.target.value)}
                className="input-base"
                placeholder="Add the place along with state and country"
              />
            </FormField>
          </div>
        </SectionCard>

        {/* Component details */}
        <SectionCard
          title="Component details"
          description="Choose a single item or bulk upload path. Supplier and origin stay close to the item details."
        >
          <div className="space-y-6">
            <div className="grid gap-3 rounded-2xl border border-white/25 bg-white/30 p-4 shadow-[var(--glass-inner)] sm:grid-cols-2 dark:border-white/10 dark:bg-white/5">
              <fieldset className="flex gap-3">
                <legend className="sr-only">Add items by</legend>
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/25 bg-white/25 px-4 py-3 shadow-[var(--glass-inner)] dark:border-white/10 dark:bg-white/5">
                  <input
                    type="radio"
                    name="itemMode"
                    checked={itemMode === "single"}
                    onChange={() => { setItemMode("single"); setManualAddMode(false); setZohoLocked(false); setLookupError(""); setComponentSuggestionsOpen(false); }}
                    className="h-4 w-4 border-slate-300 text-primary-600 focus:ring-primary-500"
                  />
                  <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">Single item</span>
                </label>
              </fieldset>
              <fieldset className="flex gap-3">
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/25 bg-white/25 px-4 py-3 shadow-[var(--glass-inner)] dark:border-white/10 dark:bg-white/5">
                  <input
                    type="radio"
                    name="itemMode"
                    checked={itemMode === "bulk"}
                    onChange={() => { setItemMode("bulk"); setManualAddMode(false); setZohoLocked(false); setLookupError(""); setComponentSuggestionsOpen(false); }}
                    className="h-4 w-4 border-slate-300 text-primary-600 focus:ring-primary-500"
                  />
                  <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">Bulk items</span>
                </label>
              </fieldset>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {itemMode === "single"
                ? "Adding one item with Zoho lookup or manual entry."
                : "Upload an Excel file to add multiple items at once."}
            </p>

            {itemMode === "bulk" && (
              <>
                <div className="mb-4 max-w-xs">
                  <FormField label="Currency" required hint="Applies to all bulk item costs and the estimated total.">
                    <select
                      value={costCurrency}
                      onChange={(e) => setCostCurrency(e.target.value as CostCurrency)}
                      className="input-base"
                      required
                    >
                      {CURRENCIES.map((currency) => (
                        <option key={currency.value} value={currency.value}>
                          {currency.label}
                        </option>
                      ))}
                    </select>
                  </FormField>
                </div>
                {bulkLineItems.length === 0 ? (
                  <div>
                    <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <label htmlFor="bulkExcelUpload" className="block text-sm text-slate-600 dark:text-slate-300">
                        Upload an Excel file with columns: <strong>Sl. No., Component Name, BOM ID, Cost per item, Quantity, Item Description, Manufacturer, Preferred Supplier, Country of Origin, Extra spares, Remarks</strong>
                      </label>
                      <button type="button" className="btn-secondary shrink-0" onClick={() => void downloadBulkTemplate()}>
                        Download Excel Template
                      </button>
                    </div>
                    <input
                      id="bulkExcelUpload"
                      name="bulkExcelUpload"
                      type="file"
                      accept=".xlsx,.xls"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setBulkUploadFileName(file.name);
                        setBulkUploadStatus(`Reading ${file.name}...`);
                        setLookupError("");
                        try {
                          const XLSX = await import("xlsx");
                          const data = await file.arrayBuffer();
                          const wb = XLSX.read(data, { type: "array" });
                          const sheetErrors: string[] = [];
                          let parsed: typeof bulkModalRows | null = null;
                          for (const sheetName of wb.SheetNames) {
                            try {
                              const ws = wb.Sheets[sheetName];
                              const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" }) as unknown[][];
                              parsed = parseBulkUploadRows(rows);
                              break;
                            } catch (sheetErr) {
                              sheetErrors.push(
                                `${sheetName}: ${sheetErr instanceof Error ? sheetErr.message : "Could not parse sheet"}`
                              );
                            }
                          }
                          if (!parsed) {
                            throw new Error(sheetErrors[0] ?? "No readable sheets found in this Excel file.");
                          }
                          setBulkModalRows(parsed);
                          setBulkUploadStatus(`Loaded ${parsed.length} item(s) from ${file.name}. Review them before adding to the request.`);
                          setBulkModalOpen(true);
                        } catch (err) {
                          const message = err instanceof Error ? err.message : "Failed to parse Excel.";
                          setBulkUploadStatus(`Could not load ${file.name}: ${message}`);
                          setLookupError(
                            message || "Failed to parse Excel. Check columns: Sl. No., Component Name, BOM ID, Cost per item, Quantity, Item Description."
                          );
                        }
                      }}
                      className="block w-full text-sm text-slate-600 file:mr-4 file:rounded-lg file:border-0 file:bg-primary-50 file:px-4 file:py-2 file:text-sm file:font-medium file:text-primary-700 hover:file:bg-primary-100 dark:file:bg-primary-900/30 dark:file:text-primary-300"
                    />
                    {bulkUploadFileName && (
                      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                        Selected file: <span className="font-medium text-slate-800 dark:text-slate-100">{bulkUploadFileName}</span>
                      </p>
                    )}
                    {bulkUploadStatus && (
                      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{bulkUploadStatus}</p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-medium text-slate-700 dark:text-slate-200">{bulkLineItems.length} item(s) added</p>
                      <button
                        type="button"
                          onClick={() => {
                            setBulkLineItems([]);
                            setEstimatedCost("");
                            setBulkUploadFileName("");
                            setBulkUploadStatus("");
                          }}
                        className="text-sm text-red-600 hover:text-red-700 dark:text-red-400"
                      >
                        Clear and upload again
                      </button>
                    </div>
                    <div className="max-h-48 overflow-auto rounded-xl border border-slate-200 dark:border-slate-600">
                      <table className="min-w-full text-sm">
                        <thead className="bg-slate-100 dark:bg-slate-800">
                          <tr>
                            <th className="px-3 py-2 text-left font-medium">Sl. No.</th>
                            <th className="px-3 py-2 text-left font-medium">Component</th>
                            <th className="px-3 py-2 text-left font-medium">BOM ID</th>
                            <th className="px-3 py-2 text-right font-medium">Cost/item</th>
                            <th className="px-3 py-2 text-right font-medium">Qty</th>
                            <th className="px-3 py-2 text-left font-medium">Manufacturer</th>
                            <th className="px-3 py-2 text-left font-medium">Supplier</th>
                            <th className="px-3 py-2 text-left font-medium">Origin</th>
                            <th className="px-3 py-2 text-left font-medium">Zoho</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                          {bulkLineItems.map((li, i) => (
                            <tr key={i}>
                              <td className="px-3 py-2">{li.slNo}</td>
                              <td className="px-3 py-2">{li.componentName}</td>
                              <td className="px-3 py-2">{li.bomId}</td>
                              <td className="px-3 py-2 text-right">{li.costPerItem}</td>
                              <td className="px-3 py-2 text-right">{li.quantity}</td>
                              <td className="px-3 py-2">{li.manufacturer}</td>
                              <td className="px-3 py-2">{li.preferredSupplier}</td>
                              <td className="px-3 py-2">{li.countryOfOrigin}</td>
                              <td className="px-3 py-2">{li.zohoAvailable === true ? "Available" : li.zohoAvailable === false ? "Not available" : "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                      Total estimated cost: {bulkLineItems.reduce((s, li) => s + li.costPerItem * li.quantity, 0).toFixed(2)} {costCurrency}
                    </p>
                  </div>
                )}
              </>
            )}

            {itemMode === "single" && (
            <>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:gap-3">
              <FormField
                label="Component Name"
                required
                className="flex-1"
                fieldId="componentDescription"
                error={fieldErrors.componentDescription}
                hint="Zoho search is the default path; manual entry stays available."
              >
                <div className="relative" ref={componentInputRef}>
                  <input
                    id="componentDescription"
                    type="text"
                    value={componentDescription || itemName}
                    onChange={(e) => {
                      const v = e.target.value;
                      setComponentDescription(v);
                      if (!zohoLocked) setItemName(v);
                      if (fieldErrors.componentDescription) setFieldErrors((prev) => ({ ...prev, componentDescription: "" }));
                      if (fieldErrors.itemName) setFieldErrors((prev) => ({ ...prev, itemName: "" }));
                    }}
                    onFocus={() => componentSearchQuery.length >= 2 && setComponentSuggestionsOpen(componentSuggestions.length > 0)}
                    onBlur={() => !manualAddMode && componentDescription.trim() && !componentSuggestionsOpen && lookupSku(componentDescription.trim())}
                    className={`input-base pr-10 ${fieldErrors.componentDescription ? "border-red-400 focus:ring-red-400/30" : ""}`}
                    placeholder={manualAddMode ? "Enter component name (not in Zoho)" : "Type to see matching items from Zoho (min 2 characters)"}
                    readOnly={manualAddMode ? false : undefined}
                    autoComplete="off"
                    required
                    aria-invalid={!!fieldErrors.componentDescription}
                    aria-describedby={fieldErrors.componentDescription ? "componentDescription-error" : undefined}
                  />
                  {!manualAddMode && (
                    <button
                      type="button"
                      onClick={() => {
                        const term = (componentDescription || itemName || "").trim();
                        if (term) lookupSku(term);
                      }}
                      disabled={lookupLoading}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 transition hover:bg-white/30 hover:text-slate-600 disabled:opacity-50 dark:text-slate-500 dark:hover:bg-white/10 dark:hover:text-slate-300"
                      aria-label="Search in Zoho"
                    >
                      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                      </svg>
                    </button>
                  )}
                  {!manualAddMode && componentSuggestionsOpen && (
                    <ul className="absolute left-0 right-0 top-full z-20 mt-1 max-h-60 overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-600 dark:bg-slate-800">
                      {componentSuggestionsLoading && componentSuggestions.length === 0 ? (
                        <li className="px-3 py-2 text-sm text-slate-500 dark:text-slate-400">Searching…</li>
                      ) : componentSuggestions.length === 0 ? (
                        <li className="px-3 py-2 text-sm text-slate-500 dark:text-slate-400">No matching items. Type more or add manually.</li>
                      ) : (
                        componentSuggestions.map((item) => (
                          <li key={item.id}>
                            <button
                              type="button"
                              className="flex w-full flex-col gap-0.5 px-3 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-700"
                              onClick={() => {
                                const display = (item.name || item.sku || "").trim();
                                setComponentDescription(display);
                                setItemName(display);
                                setBomId(item.sku ?? "");
                                setComponentSuggestionsOpen(false);
                                setComponentSuggestions([]);
                                if (display) lookupSku(display);
                              }}
                            >
                              <span className="font-medium text-slate-900 dark:text-slate-100">{item.name || item.sku || "—"}</span>
                              {item.rate != null && (
                                <span className="text-xs text-slate-500 dark:text-slate-400">
                                  {`${item.rate} ${item.unit ?? ""}`.trim()}
                                </span>
                              )}
                            </button>
                          </li>
                        ))
                      )}
                    </ul>
                  )}
                </div>
              </FormField>
              <button
                type="button"
                onClick={() => {
                  setManualAddMode(true);
                  setZohoLocked(false);
                  setLookupError("");
                  setComponentSuggestionsOpen(false);
                }}
                className="text-sm font-medium text-primary-600 hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300 whitespace-nowrap"
              >
                + Add Component
              </button>
            </div>
            {manualAddMode && (
              <p className="text-sm text-slate-500 dark:text-slate-300">
                Enter item details manually below (BOM ID, Product ID, Cost per item, etc.). Leave blank if not applicable.
              </p>
            )}

            <div className="grid gap-6 md:grid-cols-2">
              <FormField label="Item name" required fieldId="itemName" error={fieldErrors.itemName} hint="If left blank after Zoho lookup, component name will be used.">
                <input
                  id="itemName"
                  type="text"
                  value={itemName}
                  onChange={(e) => {
                    setItemName(e.target.value);
                    if (fieldErrors.itemName) setFieldErrors((prev) => ({ ...prev, itemName: "" }));
                  }}
                  readOnly={zohoLocked && !manualAddMode}
                  className={`input-base read-only:bg-white/40 read-only:border-white/40 dark:read-only:bg-white/5 dark:read-only:border-white/10 ${fieldErrors.itemName ? "border-red-400 focus:ring-red-400/30" : ""}`}
                  placeholder="Autofill from Zoho or enter manually"
                  required
                  aria-invalid={!!fieldErrors.itemName}
                  aria-describedby={fieldErrors.itemName ? "itemName-error" : undefined}
                />
              </FormField>
              <FormField label="Brand name & company" hint="Keep the vendor identity close to the item for easy review.">
                <input
                  type="text"
                  value={brandNameCompany}
                  onChange={(e) => setBrandNameCompany(e.target.value)}
                  className="input-base"
                  placeholder="Enter brand and company"
                />
              </FormField>
              <FormField
                label="Preferred supplier"
                fieldId="preferredSupplier"
                error={fieldErrors.preferredSupplier}
                hint="Optional. Add it if you already know the preferred vendor."
              >
                <input
                  id="preferredSupplier"
                  type="text"
                  value={preferredSupplier}
                  onChange={(e) => {
                    setPreferredSupplier(e.target.value);
                    if (fieldErrors.preferredSupplier) {
                      setFieldErrors((prev) => ({ ...prev, preferredSupplier: "" }));
                    }
                  }}
                  className={`input-base ${fieldErrors.preferredSupplier ? "border-red-400 focus:ring-red-400/30" : ""}`}
                  placeholder="Enter preferred supplier"
                  aria-invalid={!!fieldErrors.preferredSupplier}
                  aria-describedby={fieldErrors.preferredSupplier ? "preferredSupplier-error" : undefined}
                />
              </FormField>
              <FormField
                label="Country of origin"
                fieldId="countryOfOrigin"
                error={fieldErrors.countryOfOrigin}
                hint="Optional. Capture it when origin matters for sourcing or compliance."
              >
                <input
                  id="countryOfOrigin"
                  type="text"
                  value={countryOfOrigin}
                  onChange={(e) => {
                    setCountryOfOrigin(e.target.value);
                    if (fieldErrors.countryOfOrigin) {
                      setFieldErrors((prev) => ({ ...prev, countryOfOrigin: "" }));
                    }
                  }}
                  className={`input-base ${fieldErrors.countryOfOrigin ? "border-red-400 focus:ring-red-400/30" : ""}`}
                  placeholder="Enter country of origin"
                  aria-invalid={!!fieldErrors.countryOfOrigin}
                  aria-describedby={fieldErrors.countryOfOrigin ? "countryOfOrigin-error" : undefined}
                />
              </FormField>
              <FormField label="BOM ID" hint="Use the Zoho value when available.">
                <input
                  type="text"
                  value={bomId}
                  onChange={(e) => setBomId(e.target.value)}
                  onBlur={onBomBlur}
                  disabled={zohoLocked}
                  className="input-base"
                  placeholder="Autofill/generate if not in Zoho"
                />
              </FormField>
              <FormField label="Product ID" hint="Shown for reference when available.">
                <input
                  type="text"
                  value={productId}
                  readOnly
                  className="input-base read-only:bg-white/40 read-only:border-white/40 dark:read-only:bg-white/5 dark:read-only:border-white/10"
                  placeholder="Not used"
                />
              </FormField>
              <FormField label="Cost per item" required hint="This drives the estimated total below. Zero or blank cost cannot be submitted.">
                <input
                  id="rate"
                  type="number"
                  step="any"
                  min={0.01}
                  value={rate}
                  onChange={(e) => {
                    setRate(e.target.value);
                    if (fieldErrors.rate) setFieldErrors((prev) => ({ ...prev, rate: "" }));
                  }}
                  className={`input-base ${fieldErrors.rate ? "border-red-400 focus:ring-red-400/30" : ""}`}
                  placeholder="From Zoho or enter manually"
                  required
                  aria-invalid={!!fieldErrors.rate}
                  aria-describedby={fieldErrors.rate ? "rate-error" : undefined}
                />
                {fieldErrors.rate && (
                  <p id="rate-error" className="mt-1 text-xs text-red-600 dark:text-red-400">
                    {fieldErrors.rate}
                  </p>
                )}
              </FormField>
              <FormField label="Currency" required hint="Use the same currency for item and estimated cost.">
                <select
                  value={costCurrency}
                  onChange={(e) => setCostCurrency(e.target.value as CostCurrency)}
                  className="input-base"
                  required
                >
                  {CURRENCIES.map((currency) => (
                    <option key={currency.value} value={currency.value}>
                      {currency.label}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Quantity" required hint="Use the stepper if you want a quick adjustment.">
                <div className="flex items-stretch rounded-2xl border border-white/30 bg-white/35 shadow-[var(--glass-inner)] dark:border-white/10 dark:bg-white/5">
                  <input
                    id="quantity"
                    type="number"
                    min={1}
                    max={9999}
                    value={quantity}
                    onChange={(e) => {
                      setQuantity(e.target.value);
                      if (fieldErrors.quantity) setFieldErrors((prev) => ({ ...prev, quantity: "" }));
                    }}
                    className={`input-base w-20 min-w-0 flex-1 rounded-r-none border-0 border-r border-white/25 bg-transparent dark:border-white/10 ${fieldErrors.quantity ? "border-red-400 focus:ring-red-400/30" : ""}`}
                    required
                    aria-invalid={!!fieldErrors.quantity}
                    aria-describedby={fieldErrors.quantity ? "quantity-error" : undefined}
                  />
                  <div className="flex flex-col border-l border-white/25 dark:border-white/10">
                    <button
                      type="button"
                      aria-label="Increase quantity"
                      onClick={() => setQuantity(String(Math.min(9999, (Number(quantity) || 1) + 1)))}
                      className="flex flex-1 items-center justify-center px-2 text-slate-500 hover:bg-white/30 hover:text-slate-800 dark:hover:bg-white/10 dark:hover:text-slate-200 rounded-tr-2xl"
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" /></svg>
                    </button>
                    <button
                      type="button"
                      aria-label="Decrease quantity"
                      onClick={() => setQuantity(String(Math.max(1, (Number(quantity) || 2) - 1)))}
                      className="flex flex-1 items-center justify-center px-2 text-slate-500 hover:bg-white/30 hover:text-slate-800 dark:hover:bg-white/10 dark:hover:text-slate-200 rounded-br-2xl"
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                    </button>
                  </div>
                </div>
                {fieldErrors.quantity && (
                  <p id="quantity-error" className="mt-1 text-xs text-red-600 dark:text-red-400">
                    {fieldErrors.quantity}
                  </p>
                )}
              </FormField>
            </div>

            <FormField label="Item Description" required hint="Add any context or technical notes that help approvers review the item.">
              <textarea
                id="description"
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  if (fieldErrors.description) setFieldErrors((prev) => ({ ...prev, description: "" }));
                }}
                className={`input-base min-h-[100px] resize-y ${fieldErrors.description ? "border-red-400 focus:ring-red-400/30" : ""}`}
                placeholder="Multiple lines"
                rows={3}
                required
                aria-invalid={!!fieldErrors.description}
                aria-describedby={fieldErrors.description ? "description-error" : undefined}
              />
              {fieldErrors.description && (
                <p id="description-error" className="mt-1 text-xs text-red-600 dark:text-red-400">
                  {fieldErrors.description}
                </p>
              )}
            </FormField>

            {lookupLoading && (
              <p className="text-sm text-slate-500 dark:text-slate-300">Looking up in Zoho Books…</p>
            )}
            {lookupError && (
              <p className="text-sm text-red-600 dark:text-red-400">{lookupError}</p>
            )}
            {fieldErrors.bulkLineItems && (
              <p className="text-sm text-red-600 dark:text-red-400">{fieldErrors.bulkLineItems}</p>
            )}
            {lastLookupResponse && (
              <details className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/50">
                <summary className="cursor-pointer text-sm font-medium text-slate-600 dark:text-slate-400">
                  Last Zoho lookup response (debug)
                </summary>
                <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all text-xs text-slate-700 dark:text-slate-300">
                  {JSON.stringify(lastLookupResponse, null, 2)}
                </pre>
              </details>
            )}
            </>
            )}

            {/* Estimated cost & Need by — shown for both single and bulk */}
            <div className="grid gap-6 sm:grid-cols-2">
              {itemMode === "bulk" && bulkLineItems.length > 0 ? (
                <FormField
                  label="Estimated cost"
                  required
                  fieldId="estimatedCost"
                  error={fieldErrors.estimatedCost}
                  hint={`Auto-calculated from line items as ${bulkTotal.toFixed(2)} ${costCurrency}. You can edit it.`}
                >
                  <input
                    id="estimatedCost"
                    type="number"
                    step="any"
                    min={0.01}
                    value={estimatedCost}
                    onChange={(e) => {
                      setEstimatedCost(e.target.value);
                      if (fieldErrors.estimatedCost) setFieldErrors((prev) => ({ ...prev, estimatedCost: "" }));
                    }}
                    className={`input-base ${fieldErrors.estimatedCost ? "border-red-400 focus:ring-red-400/30" : ""}`}
                    placeholder="Estimated total"
                    required
                  />
                </FormField>
              ) : (
                <FormField label="Estimated cost (auto)" required>
                  <input
                    type="text"
                    value={displayCost ? `${displayCost} ${costCurrency}` : ""}
                    readOnly
                    className="input-base read-only:bg-white/40 read-only:border-white/40 dark:read-only:bg-white/5 dark:read-only:border-white/10"
                    placeholder="Cost per item × Quantity"
                  />
                </FormField>
              )}
              <FormField
                label="Need by date"
                required
                fieldId="needByDate"
                error={fieldErrors.needByDate}
                hint='Delivery date will not be guaranteed; this is only helpful for procurement planning.'
              >
                <input
                  id="needByDate"
                  type="date"
                  value={needByDate}
                  onChange={(e) => {
                    setNeedByDate(e.target.value);
                    if (fieldErrors.needByDate) setFieldErrors((prev) => ({ ...prev, needByDate: "" }));
                  }}
                  className={`input-base date-picker-visible ${fieldErrors.needByDate ? "border-red-400 focus:ring-red-400/30" : ""}`}
                  required
                  aria-invalid={!!fieldErrors.needByDate}
                  aria-describedby={fieldErrors.needByDate ? "needByDate-error" : undefined}
                />
              </FormField>
            </div>
          </div>

          {bulkModalOpen && typeof document !== "undefined" && createPortal(
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4" onClick={() => setBulkModalOpen(false)} role="dialog" aria-modal="true" aria-labelledby="bulk-modal-title">
              <div className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-2xl bg-white shadow-xl dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
                <div className="shrink-0 border-b border-slate-200 px-6 py-4 dark:border-slate-700">
                  <h3 id="bulk-modal-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">Bulk items — Check in Zoho</h3>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Review and run Zoho check, then add to request.</p>
                </div>
                <div className="min-h-[280px] shrink overflow-auto px-6 py-4" style={{ maxHeight: "min(70vh, 600px)" }}>
                  <table className="min-w-full text-sm">
                    <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">Sl. No.</th>
                        <th className="px-3 py-2 text-left font-medium">Component Name</th>
                        <th className="px-3 py-2 text-left font-medium">BOM ID</th>
                        <th className="px-3 py-2 text-right font-medium">Cost per item</th>
                        <th className="px-3 py-2 text-right font-medium">Quantity</th>
                        <th className="px-3 py-2 text-left font-medium">Manufacturer</th>
                        <th className="px-3 py-2 text-left font-medium">Supplier</th>
                        <th className="px-3 py-2 text-left font-medium">Origin</th>
                        <th className="px-3 py-2 text-left font-medium">Zoho check</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                      {bulkModalRows.map((row, i) => (
                        <tr key={i}>
                          <td className="px-3 py-2">{row.slNo}</td>
                          <td className="px-3 py-2">{row.componentName}</td>
                          <td className="px-3 py-2">{row.bomId}</td>
                          <td className="px-3 py-2 text-right">{row.costPerItem}</td>
                          <td className="px-3 py-2 text-right">{row.quantity}</td>
                          <td className="px-3 py-2">{row.manufacturer}</td>
                          <td className="px-3 py-2">{row.preferredSupplier}</td>
                          <td className="px-3 py-2">{row.countryOfOrigin}</td>
                          <td className="px-3 py-2">{row.zohoAvailable === true ? "Available" : row.zohoAvailable === false ? "Not available" : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="shrink-0 flex flex-wrap gap-3 border-t border-slate-200 px-6 py-4 dark:border-slate-700">
                  <button
                    type="button"
                    disabled={bulkZohoChecking}
                    onClick={async () => {
                      setBulkZohoChecking(true);
                      setLookupError("");
                      const next = await Promise.all(
                        bulkModalRows.map(async (row) => {
                          const term = (row.componentName || row.bomId || "").trim();
                          if (!term) return { ...row, zohoAvailable: false as boolean };
                          try {
                            const res = await apiFetch("/api/zoho/items?sku=" + encodeURIComponent(term));
                            const data = (await res.json()) as { found?: boolean };
                            return { ...row, zohoAvailable: !!data.found };
                          } catch {
                            return { ...row, zohoAvailable: false };
                          }
                        })
                      );
                      setBulkModalRows(next);
                      setBulkZohoChecking(false);
                    }}
                    className="btn-secondary"
                  >
                    {bulkZohoChecking ? "Checking…" : "Check in Zoho"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nextRows = bulkModalRows.map((r) => ({ ...r, zohoAvailable: r.zohoAvailable }));
                      setBulkLineItems(nextRows);
                      setEstimatedCost(nextRows.reduce((s, li) => s + li.costPerItem * li.quantity, 0).toFixed(2));
                      setBulkModalOpen(false);
                    }}
                    className="btn-primary"
                  >
                    Add to request
                  </button>
                  <button type="button" onClick={() => setBulkModalOpen(false)} className="btn-secondary">
                    Cancel
                  </button>
                </div>
              </div>
            </div>,
            document.body
          )}
        </SectionCard>

        {/* Project info */}
        <SectionCard
          title="Project, logistics & commercial"
          description="Optional details for planning, charge codes, and delivery timing."
        >
          <div className="grid gap-6 md:grid-cols-2">
            <FormField label="Project/Customer Name" hint="Search or pick from the configured list.">
              <div className="relative">
                <input
                  type="text"
                  list="project-customer-list"
                  value={projectCustomer}
                  onChange={(e) => setProjectCustomer(e.target.value)}
                  className="input-base pr-10"
                  placeholder={projectNames.length ? "Search or select..." : "Add options in Admin → Products & charge codes"}
                />
                <datalist id="project-customer-list">
                  {projectNames.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500">
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                  </svg>
                </span>
              </div>
            </FormField>
            <FormField label="Charge Code" hint="Uses the configured team list when available.">
              {currentChargeCodes.length > 0 ? (
                <select
                  value={chargeCode}
                  onChange={(e) => setChargeCode(e.target.value)}
                  className="input-base"
                >
                  <option value="">Select charge code</option>
                  {currentChargeCodes.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={chargeCode}
                  onChange={(e) => setChargeCode(e.target.value)}
                  className="input-base"
                  placeholder="Add charge codes in Admin for this team"
                />
              )}
            </FormField>
            <FormField label="Deal Name" hint="Useful if the request is tied to a CRM opportunity.">
              <input
                type="text"
                value={dealName}
                onChange={(e) => setDealName(e.target.value)}
                className="input-base"
                placeholder="Fill as per Zoho CRM if applicable"
              />
            </FormField>
            <FormField label="Deal ID" hint="Optional CRM reference.">
              <input
                type="text"
                value={dealId}
                onChange={(e) => setDealId(e.target.value)}
                className="input-base"
                placeholder="Fill as per Zoho CRM if applicable"
              />
            </FormField>
            <FormField label="Estimated PO Date" hint="Optional planning date.">
              <input
                type="date"
                value={estimatedPODate}
                onChange={(e) => setEstimatedPODate(e.target.value)}
                className="input-base date-picker-visible"
              />
            </FormField>
          </div>
        </SectionCard>

        <SectionCard
          title="Attachments"
          description="Optional quotes, specifications, drawings, or supporting documents."
        >
          <div className="space-y-3">
            <input
              id="requestAttachments"
              name="requestAttachments"
              type="file"
              multiple
              accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.gif,.zip,.txt,.csv,.msg,.eml"
              onChange={(event) => setAttachments(Array.from(event.target.files ?? []))}
              className="block w-full text-sm text-slate-600 file:mr-4 file:rounded-lg file:border-0 file:bg-primary-50 file:px-4 file:py-2 file:text-sm file:font-medium file:text-primary-700 hover:file:bg-primary-100 dark:text-slate-300 dark:file:bg-primary-900/30 dark:file:text-primary-300"
            />
            {attachments.length > 0 && (
              <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-300">
                {attachments.map((file) => (
                  <li key={`${file.name}-${file.size}`} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700">
                    <span className="truncate">{file.name}</span>
                    <span className="shrink-0 text-xs text-slate-500">{(file.size / 1024 / 1024).toFixed(2)} MB</span>
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((item) => item !== file))}
                      className="shrink-0 text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-300 dark:hover:text-red-200"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </SectionCard>

        {submitError && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            {submitError}
          </p>
        )}

        {/* Action buttons */}
        <div className="flex flex-col gap-3 sm:flex-row">
          <button
            type="submit"
            disabled={loading}
            className="btn-primary w-full sm:w-auto"
          >
            {loading
              ? mode === "edit"
                ? resubmit
                  ? "Re-submitting..."
                  : "Saving..."
                : "Creating..."
              : mode === "edit"
                ? resubmit
                  ? "Save and re-submit"
                  : "Save draft"
                : "Create Request"}
          </button>
          <button
            type="button"
            onClick={() => router.back()}
            className="btn-secondary w-full sm:w-auto"
          >
            Cancel
          </button>
        </div>

        {/* Map Flow – timeline when Team is set */}
        {teamName && (
          <SectionCard title="Approval flow preview" description="Shows the people who will see the request after submission.">
            <div className="relative py-6">
              <div className="pointer-events-none absolute left-0 right-0 top-1/2 z-0 hidden" aria-hidden>
                <div className="mx-auto h-px max-w-[85%] bg-gradient-to-r from-transparent via-slate-200 to-transparent dark:via-slate-600" />
              </div>
              <div className="relative z-10 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {TEAM_FLOW_STEPS[teamName].map((label, i) => {
                  // Steps differ by team, so each one is matched by its label rather than its position.
                  const person = (assignee: FlowAssignee | undefined) =>
                    assignee ? (assignee.name ? `${assignee.name} (${assignee.email})` : assignee.email) : "—";
                  let nameEmail = "";
                  if (label === "Requester") {
                    nameEmail = requesterNameVal ? `${requesterNameVal} (${requesterEmail})` : requesterEmail || "—";
                  } else if (label === "L1 Approver") {
                    nameEmail = flowAssignees?.l1Approver ? person(flowAssignees.l1Approver) : "";
                  } else if (label === "Department Head") {
                    nameEmail = flowAssignees?.functionalHead ? person(flowAssignees.functionalHead) : "";
                  } else if (label === "Finance Approval") {
                    nameEmail = person(flowAssignees?.financeApprover);
                  } else if (label === "CFO") {
                    nameEmail = person(flowAssignees?.cfo);
                  } else if (label === "CDO") {
                    nameEmail = person(flowAssignees?.cdo);
                  } else if (label === "Production") {
                    nameEmail = "Procurement Team";
                  }
                  return (
                    <div key={i} className="flex min-w-0 items-center">
                      <div
                        className="relative z-10 flex w-full min-w-0 flex-col rounded-xl border border-slate-200/80 bg-slate-50/80 px-4 py-3 shadow-sm transition hover:border-primary-300 hover:bg-slate-50 dark:border-slate-600/60 dark:bg-slate-800/60 dark:hover:border-primary-500 dark:hover:bg-slate-800/80"
                        title={label + (nameEmail ? ": " + nameEmail : "")}
                      >
                        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary-100 text-xs font-bold text-primary-700 dark:bg-primary-900/50 dark:text-primary-300">
                          {i + 1}
                        </span>
                        <span className="mt-2 block text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                          {label}
                        </span>
                        <span className="mt-1 block truncate text-xs text-slate-500 dark:text-slate-400" title={nameEmail || undefined}>
                          {nameEmail || "—"}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </SectionCard>
        )}
      </form>
    </div>
  );
}
