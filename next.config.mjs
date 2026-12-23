/** @type {import('next').NextConfig} */
const nextConfig = {
  // The app does not use next/image. Turning the optimizer off removes the /_next/image endpoint, whose
  // remote code execution advisories are only fixed in Next.js 15.5 and later.
  images: { unoptimized: true },
};

export default nextConfig;
