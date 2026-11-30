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

/** Properties app is smaller than salon — default 2 workers when unset. Override with NXRENT_BUILD_CPUS. */
const buildCpus = Number(process.env.NXRENT_BUILD_CPUS ?? "2");
/**
 * Custom webpack (cache off) disables Next’s auto worker — keep worker off by default so
 * parent + child don’t fight for RAM. Set NXRENT_WEBPACK_BUILD_WORKER=1 only with swap.
 */
const webpackBuildWorker = process.env.NXRENT_WEBPACK_BUILD_WORKER === "1";
/** Default on: drop webpack module cache to cut peak RAM. Set NXRENT_WEBPACK_CACHE=1 to keep cache. */
const keepWebpackCache = process.env.NXRENT_WEBPACK_CACHE === "1";
/** Skip Next’s in-build tsc (use `npm run typecheck` separately). Speeds VPS deploys. */
const skipTsBuild = process.env.NXRENT_SKIP_TS_BUILD === "1";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pdfkit", "tesseract.js"],
  devIndicators: false,
  productionBrowserSourceMaps: false,
  enablePrerenderSourceMaps: false,
  ...(skipTsBuild ? { typescript: { ignoreBuildErrors: true } } : {}),
  // Shrink NFT work — biggest leftover time after compile on this host.
  outputFileTracingExcludes: {
    "*": [
      "./node_modules/typescript/**/*",
      "./node_modules/@types/**/*",
      "./node_modules/eslint/**/*",
      "./node_modules/eslint-*/**/*",
      "./node_modules/@eslint/**/*",
      "./node_modules/tesseract.js-core/**/*",
      "./node_modules/@tesseract.js-data/**/*",
      "./node_modules/webpack/**/*",
      "./node_modules/next/dist/compiled/**/*.map",
      "./docs/**/*",
      "./scripts/**/*",
      "./.git/**/*",
    ],
    "next-server": [
      "./node_modules/typescript/**/*",
      "./node_modules/@types/**/*",
      "./node_modules/tesseract.js-core/**/*",
      "./node_modules/@tesseract.js-data/**/*",
    ],
  },
  experimental: isProd
    ? {
        webpackMemoryOptimizations: true,
        webpackBuildWorker,
        cpus: Number.isFinite(buildCpus) && buildCpus > 0 ? buildCpus : 2,
        serverSourceMaps: false,
        // Requires webpackBuildWorker=1 — leave off by default on small VPS.
        parallelServerBuildTraces: webpackBuildWorker && process.env.NXRENT_PARALLEL_TRACES !== "0",
        parallelServerCompiles: webpackBuildWorker && process.env.NXRENT_PARALLEL_COMPILES === "1",
      }
    : undefined,
  webpack: (config, { dev }) => {
    if (!dev && !keepWebpackCache) {
      config.cache = false;
    }
    return config;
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
