import { z } from "zod";
import { PRIORITIES, TEAM_NAMES } from "@/types/db";
import type { RequestInput } from "./types";

export const itemSchema = z.object({
  name: z.string().trim().min(1, "Each item needs a name"),
  quantity: z.number().int().min(1),
  price: z.number().positive("Each price must be above zero"),
  supplier: z.string().trim().optional(),
  isCharge: z.boolean().optional(),
});

export const routeSchema = z.object({
  expenseHead: z.string().min(1, "Choose an expense head"),
  budget: z.enum(["BUDGETED", "UNBUDGETED"]),
  legalDocuments: z.boolean().default(false),
  currency: z.enum(["INR", "USD", "EUR"]).default("INR"),
  items: z.array(itemSchema).min(1, "Add at least one item"),
  teamName: z.enum(TEAM_NAMES).optional(),
});

export const requestSchema = routeSchema.extend({
  ticketId: z.string().uuid().optional(),
  /** Save the draft without submitting, so files can be attached first. */
  saveOnly: z.boolean().optional(),
  title: z.string().trim().min(1, "Title is required"),
  department: z.string().trim().min(1, "Department or project is required"),
  description: z.string().optional(),
  needByDate: z.string().min(1, "Need by date is required"),
  priority: z.enum(PRIORITIES).default("MEDIUM"),
});

export function toRequestInput(body: z.infer<typeof routeSchema>): RequestInput {
  return {
    expenseHead: body.expenseHead,
    budget: body.budget,
    legalDocuments: body.legalDocuments,
    items: body.items.map((i) => ({ amount: i.price * i.quantity, currency: body.currency, isCharge: !!i.isCharge })),
  };
}

export const firstIssue = (error: z.ZodError) => error.issues[0]?.message ?? "Check the form and try again.";
