import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { PurchaseRequestForm } from "@/components/requests/PurchaseRequestForm";
import { DoaRequestForm } from "@/components/doa/DoaRequestForm";
import { doaEnabled } from "@/lib/doa/enabled";

export default async function NewRequestPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/auth/signin");
  const activeRole = session.user.activeRole;
  if (activeRole !== "REQUESTER" && activeRole !== "SUPER_ADMIN") {
    redirect("/dashboard");
  }

  if (doaEnabled()) return <DoaRequestForm userTeam={session.user.team ?? null} />;

  const requesterName = session.user.name ?? session.user.email ?? "";
  const requesterEmail = session.user.email ?? "";
  return (
    <PurchaseRequestForm
      requesterName={requesterName}
      requesterEmail={requesterEmail}
      requesterTeam={session.user.team ?? null}
      canChooseTeam={activeRole === "SUPER_ADMIN"}
    />
  );
}
