import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { AddUserFormEnhanced } from "@/components/admin/AddUserFormEnhanced";
import Link from "next/link";
import { ROLE_LABELS } from "@/lib/constants";
import type { UserRole } from "@/types/db";

const ROLES: UserRole[] = [
  "REQUESTER",
  "VERTICAL_OWNER",
  "FUNCTIONAL_HEAD",
  "L1_APPROVER",
  "FINANCE_APPROVER",
  "CFO",
  "CDO",
  "PRODUCTION",
  // the role exists only where the new version's database changes have been made
  ...(process.env.NEXT_PUBLIC_DOA_ENABLED === "true" ? (["AUDITOR"] as const) : []),
  "SUPER_ADMIN",
];

export default async function AddUserPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/auth/signin");
  if (!session.user.roles?.includes("SUPER_ADMIN")) redirect("/dashboard");

  return (
    <div>
      <div className="old-back mb-6">
        <Link href="/admin" className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white">
          ← Back to User management
        </Link>
      </div>
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Add user</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-200">
          Add a user by email and assign a role. When they sign in with Azure AD (corporate email), they will get this role. Use corporate email IDs only.
        </p>
      </div>
      <AddUserFormEnhanced roles={ROLES} roleLabels={ROLE_LABELS} />
    </div>
  );
}
