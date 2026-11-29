import type { NextConfig } from "next";
import { appContentSecurityPolicy } from "./lib/content-security-policy";

const isProd = process.env.NODE_ENV === "production";

const securityHeaders: { key: string; value: string }[] = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-site" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  { key: "X-DNS-Prefetch-Control", value: "off" },
];

if (isProd) {
  securityHeaders.push({
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  });
}

/** Default 1 for 2–4GB VPS; raise via NXRENT_BUILD_CPUS on larger hosts. */
const buildCpus = Number(process.env.NXRENT_BUILD_CPUS ?? "1");
/**
 * Custom webpack (cache off) disables Next’s auto worker — keep worker off by default so
 * parent + child don’t fight for ~2GB RAM. Set NXRENT_WEBPACK_BUILD_WORKER=1 only with swap.
 */
const webpackBuildWorker = process.env.NXRENT_WEBPACK_BUILD_WORKER === "1";
/** Default on: drop webpack module cache to cut peak RAM (slower rebuilds). Set NXRENT_WEBPACK_CACHE=1 to keep cache. */
const keepWebpackCache = process.env.NXRENT_WEBPACK_CACHE === "1";

const nextConfig: NextConfig = {
  // PDFKit loads Helvetica.afm from its package dir; bundling breaks those paths.
  serverExternalPackages: ["pdfkit"],
  devIndicators: false,
  productionBrowserSourceMaps: false,
  // Prerender source maps add memory after compile; off for small VPS deploys.
  enablePrerenderSourceMaps: false,
  // Former /home2 redesign preview — keep permanent redirects after removing stub pages.
  async redirects() {
    return [
      { source: "/home2", destination: "/", permanent: true },
      { source: "/home2/features", destination: "/features", permanent: true },
      { source: "/home2/industries", destination: "/industries", permanent: true },
      { source: "/home2/pricing", destination: "/pricing", permanent: true },
    ];
  },
  experimental: isProd
    ? {
        // Lower peak webpack memory on small VPS hosts (see nextjs.org/docs/app/guides/memory-usage).
        webpackMemoryOptimizations: true,
        webpackBuildWorker,
        cpus: Number.isFinite(buildCpus) && buildCpus > 0 ? buildCpus : 1,
        serverSourceMaps: false,
      }
    : undefined,
  webpack: (config, { dev }) => {
    if (!dev && !keepWebpackCache) {
      // Disk/memory webpack cache is a common OOM amplifier on 2–4GB hosts.
      config.cache = false;
    }
    return config;
  },
  outputFileTracingIncludes: {
    "/api/tenant-documents": ["./storage/tenant-documents/**/*"],
    "/api/tenant-documents/[id]": ["./storage/tenant-documents/**/*"],
  },
  async headers() {
    return [
      {
        source: "/api/:path*",
        headers: [
          { key: "Cache-Control", value: "no-store, no-cache, must-revalidate, max-age=0" },
          { key: "Pragma", value: "no-cache" },
          { key: "Expires", value: "0" },
        ],
      },
      {
        source: "/api/auth/:path*",
        headers: [
          { key: "Cache-Control", value: "no-store, no-cache, must-revalidate, max-age=0" },
          { key: "Pragma", value: "no-cache" },
          { key: "Expires", value: "0" },
        ],
      },
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: appContentSecurityPolicy() },
          ...securityHeaders,
        ],
      },
    ];
  },
};

export default nextConfig;
