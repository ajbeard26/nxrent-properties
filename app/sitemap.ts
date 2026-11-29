import type { MetadataRoute } from "next";
import {
  listIndexablePublicLocationPaths,
  listIndexablePublicSalonSlugs,
  listPublicCityDirectory,
} from "@/lib/public-city-pages";
import { INDUSTRY_PAGES } from "@/lib/industry-pages";
import { getMarketplaceBaseUrl, isDemoDeployment } from "@/lib/site-urls";

// Public inventory changes independently of releases and requires live database access.
export const dynamic = "force-dynamic";

const STATIC_PATHS: { path: string; changeFrequency: MetadataRoute.Sitemap[0]["changeFrequency"]; priority: number }[] =
  [
    { path: "/", changeFrequency: "weekly", priority: 1 },
    { path: "/features", changeFrequency: "monthly", priority: 0.9 },
    { path: "/compare", changeFrequency: "monthly", priority: 0.7 },
    { path: "/about", changeFrequency: "monthly", priority: 0.65 },
    { path: "/roadtoowners", changeFrequency: "weekly", priority: 0.85 },
    { path: "/roadtoowners/rules", changeFrequency: "monthly", priority: 0.45 },
    { path: "/pricing", changeFrequency: "weekly", priority: 0.9 },
    { path: "/ca", changeFrequency: "monthly", priority: 0.8 },
    { path: "/industries", changeFrequency: "monthly", priority: 0.85 },
    { path: "/booth-rent", changeFrequency: "daily", priority: 0.85 },
    { path: "/register", changeFrequency: "monthly", priority: 0.85 },
    { path: "/contact-support", changeFrequency: "yearly", priority: 0.5 },
    { path: "/privacy", changeFrequency: "yearly", priority: 0.4 },
    { path: "/terms", changeFrequency: "yearly", priority: 0.4 },
    { path: "/legal/sms-opt-in", changeFrequency: "yearly", priority: 0.4 },
    { path: "/legal/nxrent-payments", changeFrequency: "yearly", priority: 0.4 },
    { path: "/referral-program", changeFrequency: "monthly", priority: 0.55 },
    { path: "/ambassadors", changeFrequency: "monthly", priority: 0.7 },
    { path: "/ambassadors/apply", changeFrequency: "monthly", priority: 0.65 },
  ];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (isDemoDeployment()) {
    return [];
  }

  const base = getMarketplaceBaseUrl();
  const lastModified = new Date();

  const staticEntries = STATIC_PATHS.map(({ path, changeFrequency, priority }) => ({
    url: `${base}${path}`,
    lastModified,
    changeFrequency,
    priority,
  }));

  const [cities, salonSlugs, publicLocations] = await Promise.all([
    listPublicCityDirectory(),
    listIndexablePublicSalonSlugs(),
    listIndexablePublicLocationPaths(),
  ]);

  const industryEntries = INDUSTRY_PAGES.map((industry) => ({
    url: `${base}/industries/${industry.slug}`,
    lastModified,
    changeFrequency: "monthly" as const,
    priority: 0.78,
  }));

  const cityEntries = cities.map((city) => ({
    url: `${base}/booth-rent/${city.slug}`,
    lastModified,
    changeFrequency: "daily" as const,
    priority: 0.8,
  }));

  const salonEntries = salonSlugs.map((slug) => ({
    url: `${base}/salon/${slug}`,
    lastModified,
    changeFrequency: "weekly" as const,
    priority: 0.75,
  }));

  const locationEntries = publicLocations.map(({ salonSlug, locationId }) => ({
    url: `${base}/salon/${salonSlug}/locations/${locationId}`,
    lastModified,
    changeFrequency: "weekly" as const,
    priority: 0.7,
  }));

  return [
    ...staticEntries,
    ...industryEntries,
    ...cityEntries,
    ...salonEntries,
    ...locationEntries,
  ];
}
