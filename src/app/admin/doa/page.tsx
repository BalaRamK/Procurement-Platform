import { notFound } from "next/navigation";
import { doaEnabled } from "@/lib/doa/enabled";
import { DoaSettings } from "@/components/doa/DoaSettings";

export default function AdminDoaPage() {
  if (!doaEnabled()) notFound();
  return <DoaSettings />;
}
