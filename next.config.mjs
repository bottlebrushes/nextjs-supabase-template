import bundleAnalyzer from '@next/bundle-analyzer';

const withBundleAnalyzer = bundleAnalyzer({
  enabled: process.env.ANALYZE === 'true',
});

/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: {
    ignoreBuildErrors: false,
  },
  images: {
    remotePatterns: [],
  },
  experimental: {
    optimizeCss: true,
    optimisticClientCache: undefined,
    serverActions: {
      allowedForwardedHosts: ['localhost'],
    },
    staleTimes: {
      dynamic: 0,
    },
  },
  serverExternalPackages: ['@supabase/ssr'],
  reactStrictMode: true,
}

export default withBundleAnalyzer(nextConfig)
