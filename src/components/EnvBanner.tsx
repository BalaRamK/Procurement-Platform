import { appEnv, emailModeDescription } from "@/lib/app-env";

/** A strip across the top of every page on the test site. Renders nothing on the live site. */
export function EnvBanner() {
  if (appEnv() === "production") return null;
  return (
    <div
      role="status"
      data-env-banner=""
      className={`${process.env.NEXT_PUBLIC_DOA_ENABLED === "true" ? "" : "sticky top-0 z-[200] "}border-b border-[#F76641]/50 bg-[#FFEDE6] px-4 py-1.5 text-center text-[12.5px] font-semibold text-[#B8360F]`}
    >
      TEST SITE · a copy of the live data, changes here do not affect the live system · {emailModeDescription()}
    </div>
  );
}
