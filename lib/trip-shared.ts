/** Client-safe Trip.com affiliate helpers (Benefits Center travel search). */

export const TRIP_DEFAULT_ALLIANCE_ID = "8271733";
export const TRIP_DEFAULT_SITE_ID = "314268123";
export const TRIP_DEFAULT_SHORT_LINK = "https://www.trip.com/t/BXo54Wz2qU2";

export type TripSearchTab = "hotels" | "flights" | "trains" | "cars" | "tours";

export type TripAffiliateConfig = {
  allianceId: string;
  siteId: string;
  tripSub1: string;
  embedHtml: string | null;
};

export function defaultTripAffiliateConfig(): TripAffiliateConfig {
  return {
    allianceId: TRIP_DEFAULT_ALLIANCE_ID,
    siteId: TRIP_DEFAULT_SITE_ID,
    tripSub1: "nxrent-benefits",
    embedHtml: null,
  };
}

function appendAffiliateParams(url: URL, config: TripAffiliateConfig) {
  url.searchParams.set("Allianceid", config.allianceId);
  url.searchParams.set("SID", config.siteId);
  if (config.tripSub1.trim()) {
    url.searchParams.set("trip_sub1", config.tripSub1.trim());
  }
}

export function buildTripHotelsUrl(
  input: { destination: string; checkIn: string; checkOut: string },
  config: TripAffiliateConfig,
): string {
  const url = new URL("https://www.trip.com/hotels/list");
  url.searchParams.set("cityName", input.destination.trim());
  if (input.checkIn) url.searchParams.set("checkin", input.checkIn);
  if (input.checkOut) url.searchParams.set("checkout", input.checkOut);
  appendAffiliateParams(url, config);
  return url.toString();
}

export function buildTripFlightsUrl(
  input: { from: string; to: string; departDate: string; returnDate?: string },
  config: TripAffiliateConfig,
): string {
  const url = new URL("https://www.trip.com/flights/ShowFareFirst");
  url.searchParams.set("dcity", input.from.trim().toUpperCase());
  url.searchParams.set("acity", input.to.trim().toUpperCase());
  if (input.departDate) url.searchParams.set("ddate", input.departDate);
  if (input.returnDate) {
    url.searchParams.set("rdate", input.returnDate);
    url.searchParams.set("triptype", "1");
  } else {
    url.searchParams.set("triptype", "0");
  }
  url.searchParams.set("class", "Y");
  appendAffiliateParams(url, config);
  return url.toString();
}

export function buildTripTrainsUrl(
  input: { from: string; to: string; departDate: string },
  config: TripAffiliateConfig,
): string {
  const url = new URL("https://www.trip.com/trains/");
  if (input.from.trim()) url.searchParams.set("from", input.from.trim());
  if (input.to.trim()) url.searchParams.set("to", input.to.trim());
  if (input.departDate) url.searchParams.set("date", input.departDate);
  appendAffiliateParams(url, config);
  return url.toString();
}

export function buildTripCarsUrl(
  input: { location: string; pickupDate: string },
  config: TripAffiliateConfig,
): string {
  const url = new URL("https://www.trip.com/cars/");
  if (input.location.trim()) url.searchParams.set("location", input.location.trim());
  if (input.pickupDate) url.searchParams.set("pickupDate", input.pickupDate);
  appendAffiliateParams(url, config);
  return url.toString();
}

export function buildTripToursUrl(input: { destination?: string }, config: TripAffiliateConfig): string {
  const url = new URL("https://www.trip.com/things-to-do/");
  if (input.destination?.trim()) url.searchParams.set("city", input.destination.trim());
  appendAffiliateParams(url, config);
  return url.toString();
}

export function buildTripHomeUrl(config: TripAffiliateConfig): string {
  const url = new URL("https://www.trip.com/");
  appendAffiliateParams(url, config);
  return url.toString();
}
