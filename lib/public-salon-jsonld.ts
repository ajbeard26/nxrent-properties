import type { PublicSalonPageData } from "@/lib/public-salon";
import { hoursToOpeningHoursSpecification } from "@/lib/public-salon-hours";

/** JSON-LD for public salon landing (`/salon/[slug]`). */
export function buildPublicSalonJsonLd(
  data: PublicSalonPageData,
  canonicalUrl: string,
  imageUrl: string,
): Record<string, unknown> {
  const name = data.displayName;
  const description =
    data.bio?.trim() ||
    `${name} offers salon suite and booth rentals on NXRENT. View available suites and apply.`;

  const row: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "BeautySalon",
    name,
    description,
    url: canonicalUrl,
    image: [imageUrl],
  };

  if (data.location) {
    const street = data.location.lines[0]?.trim();
    const city = data.location.city?.trim();
    const region = data.location.state?.trim();
    row.address = {
      "@type": "PostalAddress",
      ...(street ? { streetAddress: street } : {}),
      ...(city ? { addressLocality: city } : {}),
      ...(region ? { addressRegion: region } : {}),
      addressCountry: "US",
    };
    if (data.location.phone?.trim()) {
      row.telephone = data.location.phone.trim();
    }
  }

  const openingHours = hoursToOpeningHoursSpecification(data.hours.rawHours);
  if (openingHours.length) {
    row.openingHoursSpecification = openingHours;
  }

  return row;
}
