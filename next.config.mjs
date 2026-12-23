// BASE_PATH is the path the app is served under, e.g. "/v2" for the test copy that shares the live address.
// Leave it unset for the live site (served at the root). It must be set when building, because Next.js bakes it in.
const basePath = (process.env.BASE_PATH ?? "").trim().replace(/\/+$/, "");

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(basePath ? { basePath } : {}),
  env: { NEXT_PUBLIC_BASE_PATH: basePath, NEXT_PUBLIC_DOA_ENABLED: process.env.DOA_ENABLED === "true" ? "true" : "" },
  // The app does not use next/image. Turning the optimizer off removes the /_next/image endpoint, whose
  // remote code execution advisories are only fixed in Next.js 15.5 and later.
  images: { unoptimized: true },
  // runs src/instrumentation.ts (the hourly away-notice check); the current version is left as it is
  ...(process.env.DOA_ENABLED === "true" ? { experimental: { instrumentationHook: true } } : {}),
};

export default nextConfig;
