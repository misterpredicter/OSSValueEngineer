/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  eslint: {
    // Lint is run explicitly via `npm run lint`; do not block production builds on it.
    ignoreDuringBuilds: true,
  },
  // Keep native/server-only packages out of the client bundle.
  serverExternalPackages: ["@prisma/client", "@noble/hashes"],
};

export default nextConfig;
