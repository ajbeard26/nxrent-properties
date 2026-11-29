import type { MetadataRoute } from "next";
import { getMarketplaceBaseUrl, isDemoDeployment } from "@/lib/site-urls";

export default function robots(): MetadataRoute.Robots {
  const base = getMarketplaceBaseUrl();

  if (isDemoDeployment()) {
    return {
      rules: [{ userAgent: "*", disallow: "/" }],
    };
  }

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/api/",
          "/admin/",
          "/portal/",
          "/dashboard/",
          "/settings/",
          "/tenants/",
          "/invoices/",
          "/account-status",
          "/verify-email",
          "/reset-password",
          "/secure-account",
          "/forgot-password",
        ],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
