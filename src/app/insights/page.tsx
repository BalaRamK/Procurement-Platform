import { notFound } from "next/navigation";
import { doaEnabled } from "@/lib/doa/enabled";
import { ReportsView } from "@/components/insights/ReportsView";

export const dynamic = "force-dynamic";

export default function InsightsPage() {
  if (!doaEnabled()) notFound();
  return <ReportsView />;
}
