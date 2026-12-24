import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { PurchaseRequestForm } from "@/components/requests/PurchaseRequestForm";
import { DoaRequestForm } from "@/components/doa/DoaRequestForm";
import { doaEnabled } from "@/lib/doa/enabled";
import { asCopy, loadFormValues } from "@/lib/doa/form-values";

export default async function NewRequestPage({ searchParams }: { searchParams: Promise<{ copy?: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/auth/signin");
  const activeRole = session.user.activeRole;
  // the new version goes by every role the person holds, as its New request button and API do
  const mayRaise = (role: string | null | undefined) => role === "REQUESTER" || role === "SUPER_ADMIN";
  if (doaEnabled() ? !session.user.roles?.some(mayRaise) : !mayRaise(activeRole)) {
    redirect("/dashboard");
  }

  if (doaEnabled()) {
    // "copy as a new request": only one's own, and it starts as an ordinary unsaved form
    const { copy } = await searchParams;
    const from = copy && session.user.id ? await loadFormValues(copy, session.user.id) : null;
    return <DoaRequestForm key={copy ?? "new"} userTeam={session.user.team ?? null} initial={from ? asCopy(from) : undefined} />;
  }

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
