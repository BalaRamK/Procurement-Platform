import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { doaEnabled } from "@/lib/doa/enabled";

export default async function Home() {
  const session = await getServerSession(authOptions);
  if (session) redirect(doaEnabled() ? "/inbox" : "/dashboard");
  redirect("/auth/signin");
}
