/** @type {import('next').NextConfig} */
const nextConfig = {
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    // Type correctness is enforced by the dedicated `npm run typecheck`
    // script; skipping it here keeps constrained build sandboxes from OOMing
    // during Next's separate type-check worker.
    ignoreBuildErrors: true,
  },
  images: { unoptimized: true },
  experimental: {
    optimizePackageImports: ['lucide-react', 'recharts', 'date-fns'],
  },
};

module.exports = nextConfig;
