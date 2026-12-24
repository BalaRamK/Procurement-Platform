import { getServerSession } from "next-auth";
import { redirect, notFound } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import { ensureProductionStatusAccessColumn } from "@/lib/production-status-access";
import { EditUserFormEnhanced } from "@/components/admin/EditUserFormEnhanced";
import Link from "next/link";
import { ROLE_LABELS } from "@/lib/constants";
import type { UserRole, User } from "@/types/db";
import { asRolesArray } from "@/types/db";

const ROLES: UserRole[] = [
  "SUPER_ADMIN",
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
];

export default async function EditUserPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/auth/signin");
  if (!session.user.roles?.includes("SUPER_ADMIN")) redirect("/dashboard");

  const { id } = await params;
  await ensureProductionStatusAccessColumn();
  const user = await queryOne<User>(
    "SELECT id, email, name, roles, team, status, production_status_access, to_jsonb(users)->>'insights_access' AS insights_access FROM users WHERE id = $1",
    [id]
  );
  if (!user) notFound();

  return (
    <div>
      <div className="old-back mb-6">
        <Link href="/admin" className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900">
          ← Back to User management
        </Link>
      </div>
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-slate-900">Edit user</h1>
        <p className="mt-1 text-sm text-slate-500">
          Update email, name, role, team, or status. Disabled users cannot sign in.
        </p>
      </div>
      <EditUserFormEnhanced user={user} roleLabels={ROLE_LABELS} roles={ROLES} />
    </div>
  );
}
