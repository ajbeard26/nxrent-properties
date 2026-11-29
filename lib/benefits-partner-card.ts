import { buildTripHomeUrl, buildTripHotelsUrl, type TripAffiliateConfig } from "@/lib/trip-shared";

export type BenefitPartnerCard = {
  id: "trip-hotels";
  provider: "Trip.com";
  headline: string;
  description: string;
  badge: "Travel";
  href: string;
  city: string | null;
};

function isoDateInTimeZone(timeZone: string, addDays: number) {
  const shifted = new Date(Date.now() + addDays * 24 * 60 * 60 * 1000);
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(shifted);
  } catch {
    return shifted.toISOString().slice(0, 10);
  }
}

/** Real Trip.com affiliate card for the salon city. No promo code is invented. */
export function tripHotelsPartnerCard(input: {
  city: string | null;
  timeZone: string;
  config: TripAffiliateConfig;
}): BenefitPartnerCard {
  const city = input.city?.trim() || null;
  if (!city) {
    return {
      id: "trip-hotels",
      provider: "Trip.com",
      headline: "Hotels on Trip.com",
      description: "Member rates through the NXRENT Trip.com link. Add a location city to open on your salon.",
      badge: "Travel",
      href: buildTripHomeUrl(input.config),
      city: null,
    };
  }
  return {
    id: "trip-hotels",
    provider: "Trip.com",
    headline: `Hotels in ${city}`,
    description: "Member rates on Trip.com for your salon city. Opens Trip.com to compare live prices.",
    badge: "Travel",
    href: buildTripHotelsUrl(
      {
        destination: city,
        checkIn: isoDateInTimeZone(input.timeZone, 0),
        checkOut: isoDateInTimeZone(input.timeZone, 3),
      },
      input.config,
    ),
    city,
  };
}
