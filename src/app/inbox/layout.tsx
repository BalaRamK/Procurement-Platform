import { notFound } from "next/navigation";
import { doaEnabled } from "@/lib/doa/enabled";

// decided here, above the loading placeholder, so the older version answers "not found" properly
export default function InboxLayout({ children }: { children: React.ReactNode }) {
  if (!doaEnabled()) notFound();
  return children;
}
