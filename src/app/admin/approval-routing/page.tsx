import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { authOptions } from "@/lib/auth";
import { doaEnabled } from "@/lib/doa/enabled";
import { query } from "@/lib/db";
import { getSkipL1Teams } from "@/lib/approval-routing";
import { startsAtFinance } from "@/lib/team-flow";
import { asRolesArray, TEAM_NAMES, type TeamName } from "@/types/db";
import { ApprovalRoutingSettings, type TeamRoutingRow } from "@/components/admin/ApprovalRoutingSettings";

export const dynamic = "force-dynamic";

const TEAM_LABELS: Record<TeamName, string> = {
  INNOVATION: "Innovation",
  ENGINEERING: "Engineering",
  SALES: "Sales",
  DEPLOYMENT: "Deployment",
  ADVANCED_PROCUREMENT: "Advanced Procurement",
};

export default async function ApprovalRoutingPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/auth/signin");
  if (!session.user.roles?.includes("SUPER_ADMIN")) redirect("/dashboard");

  const [skipTeams, people] = await Promise.all([
    getSkipL1Teams(),
    query<{ team: TeamName | null; roles: unknown; name: string | null; email: string }>(
      `SELECT team, roles, name, email FROM users WHERE status = true AND team IS NOT NULL ORDER BY name NULLS LAST, email`
    ),
  ]);

  const rows: TeamRoutingRow[] = TEAM_NAMES.map((team) => {
    const inTeam = people.filter((person) => person.team === team);
    const namesWithRole = (role: "FUNCTIONAL_HEAD" | "L1_APPROVER") =>
      inTeam.filter((person) => asRolesArray(person.roles).includes(role)).map((person) => person.name || person.email);
    return {
      team,
      label: TEAM_LABELS[team],
      deptHeads: namesWithRole("FUNCTIONAL_HEAD"),
      l1Approvers: namesWithRole("L1_APPROVER"),
      skip: !startsAtFinance(team) && skipTeams.includes(team),
      fixedFlow: startsAtFinance(team)
        ? "Fixed flow: requests go to Finance approval, then the CFO and the CDO. L1 and Department Head approval are not part of this team's flow."
        : undefined,
    };
  });

  return (
    <div>
      <div className="old-back mb-6">
        <Link href="/admin" className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white">
          ← Back to User management
        </Link>
      </div>
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">{doaEnabled() ? "Earlier route settings" : "Approval routing"}</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-200">
          Choose which teams skip L1 approval. For those teams, new and re-raised requests go straight to the Department Head, which
          suits a team where one person holds both roles.
        </p>
      </div>
      <ApprovalRoutingSettings rows={rows} />
    </div>
  );
}
