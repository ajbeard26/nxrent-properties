export type IndustryPage = {
  slug: string;
  name: string;
  shortName: string;
  eyebrow: string;
  title: string;
  description: string;
  searchDescription: string;
  audience: string;
  keywords: string[];
  challenges: string[];
  capabilities: { title: string; body: string }[];
  faq: { question: string; answer: string }[];
};

export const INDUSTRY_PAGES: IndustryPage[] = [
  {
    slug: "salon-suites",
    name: "Salon suite management software",
    shortName: "Salon suites",
    eyebrow: "For salon suite operators",
    title: "Run every salon suite from one calm workspace.",
    description:
      "Collect suite rent, manage occupancy, track agreements, and give independent beauty professionals a polished renter portal.",
    searchDescription:
      "Salon suite management software for rent collection, renter portals, occupancy, leases, maintenance, and multi-location reporting.",
    audience: "Salon suite owners and multi-location beauty workspace operators",
    keywords: ["salon suite management software", "salon suite software", "beauty suite management"],
    challenges: [
      "Know which suites are occupied, available, or approaching renewal.",
      "Collect recurring rent without manually checking every payment.",
      "Keep renter documents, maintenance, and communication together.",
    ],
    capabilities: [
      { title: "Live suite operations", body: "See occupancy, rent, renter status, and upcoming vacancies by location." },
      { title: "Reliable collections", body: "Create recurring invoices, enable autopay, and follow up on overdue balances." },
      { title: "Professional renter portal", body: "Give renters one place for payments, documents, messages, and maintenance." },
    ],
    faq: [
      { question: "Can NXRENT manage more than one salon suite location?", answer: "Yes. Multi-location plans organize suites, renters, collections, and performance by location from one owner account." },
      { question: "Do renters need to buy an NXRENT plan?", answer: "No. Renters use their own portal at no charge to view invoices, pay rent, access documents, and contact the workspace." },
    ],
  },
  {
    slug: "barbershops",
    name: "Barbershop booth and chair rental software",
    shortName: "Barbershops",
    eyebrow: "For barbershop owners",
    title: "Manage chair rent without managing another spreadsheet.",
    description:
      "Track booth and chair renters, recurring rent, agreements, and payment history while barbers keep their own independent businesses.",
    searchDescription:
      "Barbershop chair rental and booth rent software with recurring invoices, payment tracking, renter portals, agreements, and maintenance.",
    audience: "Barbershops that rent chairs or booths to independent professionals",
    keywords: ["barbershop chair rental software", "barber booth rent software", "barbershop renter management"],
    challenges: [
      "Handle weekly, biweekly, monthly, or custom chair-rent schedules.",
      "Separate each barber's portal and payment history from the owner workspace.",
      "Track agreements, notices, and shop maintenance without scattered texts.",
    ],
    capabilities: [
      { title: "Flexible chair billing", body: "Create custom billing schedules and see every open or paid invoice." },
      { title: "Independent renter access", body: "Each barber receives a private portal and never needs an owner plan." },
      { title: "Shop-wide visibility", body: "Review occupied chairs, overdue rent, documents, and work orders in one place." },
    ],
    faq: [
      { question: "Can I charge weekly chair rent?", answer: "Yes. NXRENT supports weekly, monthly, and custom billing schedules for each renter." },
      { question: "Can barbers pay through my own payment provider?", answer: "Yes. Owners connect their supported Stripe or Square account, and renter payments are processed through that connected provider." },
    ],
  },
  {
    slug: "nail-lash-studios",
    name: "Nail, lash, and brow studio rental software",
    shortName: "Nail and lash studios",
    eyebrow: "For nail, lash, and brow studios",
    title: "Keep every station, room, and renter organized.",
    description:
      "Manage independent nail artists, lash technicians, and brow professionals with rent collection, license tracking, and renter portals.",
    searchDescription:
      "Rental management software for nail salons, lash studios, and brow studios with station rent, license tracking, documents, and renter portals.",
    audience: "Nail salons, lash studios, brow studios, and beauty collectives",
    keywords: ["nail salon booth rental software", "lash studio rental software", "beauty station rental management"],
    challenges: [
      "Manage a mix of stations, private rooms, and flexible rental terms.",
      "Track professional licenses, insurance, and renewal dates by specialty.",
      "Collect rent and send reminders without interrupting client work.",
    ],
    capabilities: [
      { title: "Specialty-aware records", body: "Track licenses, insurance, education records, and expiration reminders." },
      { title: "Station and room management", body: "Assign renters to a saved space and keep location occupancy current." },
      { title: "Automated communication", body: "Send transactional reminders and keep two-way renter messages organized." },
    ],
    faq: [
      { question: "Can NXRENT track different license types?", answer: "Yes. Workspaces can organize specialty-based license and compliance records, including expiration dates and renewal requests." },
      { question: "Can one renter work as both staff and an independent renter?", answer: "Yes. Team access supports owner, staff, renter, and combined staff-and-renter roles." },
    ],
  },
  {
    slug: "spa-wellness-rooms",
    name: "Spa and wellness room rental software",
    shortName: "Spa and wellness rooms",
    eyebrow: "For spa and wellness workspaces",
    title: "Operate treatment-room rentals with less administration.",
    description:
      "Organize room renters, recurring payments, insurance records, maintenance, and multi-location performance for wellness professionals.",
    searchDescription:
      "Spa room and wellness suite rental software for massage therapists, estheticians, wellness professionals, rent collection, and compliance.",
    audience: "Spas and wellness centers renting rooms to independent practitioners",
    keywords: ["spa room rental software", "massage room rental management", "wellness suite management software"],
    challenges: [
      "Coordinate treatment rooms across independent practitioners and locations.",
      "Keep insurance and professional credentials current.",
      "Separate rent operations from appointment and clinical systems.",
    ],
    capabilities: [
      { title: "Room occupancy", body: "Track assignments, vacancies, rates, and renter status by location." },
      { title: "Document compliance", body: "Store insurance and credentials with reminders before they expire." },
      { title: "Operational separation", body: "Manage rent, facilities, and agreements without replacing practitioners' booking tools." },
    ],
    faq: [
      { question: "Is NXRENT a client booking system?", answer: "No. NXRENT manages the owner-to-renter relationship: rent, spaces, documents, communication, and operations. Practitioners can keep their preferred booking tools." },
      { question: "Can I require current insurance before online payment?", answer: "Yes. Workspaces can configure compliance gates around required renter documents." },
    ],
  },
  {
    slug: "tattoo-studios",
    name: "Tattoo studio booth rental software",
    shortName: "Tattoo studios",
    eyebrow: "For tattoo studio operators",
    title: "Keep artist rent, spaces, and studio records in order.",
    description:
      "Manage independent artist rent, station or room assignments, agreements, documents, and maintenance without mixing them into client scheduling.",
    searchDescription:
      "Tattoo studio booth rental software for independent artist rent, station assignments, agreements, documents, maintenance, and payments.",
    audience: "Tattoo studios renting stations or rooms to independent artists",
    keywords: ["tattoo studio booth rental software", "tattoo artist rent management", "tattoo station rental software"],
    challenges: [
      "Track artist rent separately from appointments and deposits paid by clients.",
      "Maintain clear agreements and workspace records for every artist.",
      "Keep shared-facility maintenance visible from report to resolution.",
    ],
    capabilities: [
      { title: "Artist rent ledger", body: "Keep invoices, payments, credits, and balances organized by renter." },
      { title: "Agreements and documents", body: "Store contracts, acknowledgments, and workspace files in one record." },
      { title: "Maintenance workflow", body: "Receive requests, assign work, and preserve status and message history." },
    ],
    faq: [
      { question: "Does NXRENT process tattoo appointment deposits?", answer: "NXRENT is focused on rent and workspace operations between owners and independent artists, not client appointment deposits." },
      { question: "Can artists use NXRENT from a phone?", answer: "Yes. The renter portal is mobile-ready and works in modern phone browsers." },
    ],
  },
  {
    slug: "shared-beauty-workspaces",
    name: "Shared beauty workspace management software",
    shortName: "Beauty workspaces",
    eyebrow: "For flexible beauty workspaces",
    title: "One rental workspace for every beauty specialty.",
    description:
      "Run a mixed community of stylists, barbers, nail artists, estheticians, massage therapists, and other independent professionals.",
    searchDescription:
      "Shared beauty workspace management software for mixed-specialty renters, flexible spaces, rent collection, compliance, and multi-location operations.",
    audience: "Beauty collectives and shared workspaces with multiple professional specialties",
    keywords: ["beauty workspace management software", "shared salon workspace software", "beauty collective rental management"],
    challenges: [
      "Support multiple specialties without forcing every renter into one workflow.",
      "Manage private suites, open stations, and rooms across locations.",
      "Give owners one operational view while renters retain separate access.",
    ],
    capabilities: [
      { title: "Flexible workspace structure", body: "Organize locations, suites, rooms, booths, chairs, and stations with clear assignments." },
      { title: "Role-based access", body: "Support owners, staff, renters, and people who work on both sides of the business." },
      { title: "Salon-first operations", body: "Use specialty compliance and beauty-rental workflows without being limited to a traditional salon." },
    ],
    faq: [
      { question: "Does the workspace have to be a salon?", answer: "No. NXRENT is geared toward beauty and wellness rentals, but it supports any owner who rents suites, rooms, booths, chairs, or stations to independent professionals." },
      { question: "Can different locations have different types of spaces?", answer: "Yes. Each location can have its own saved spaces, renters, occupancy, payment activity, and operational reporting." },
    ],
  },
];

export function getIndustryPage(slug: string): IndustryPage | null {
  return INDUSTRY_PAGES.find((page) => page.slug === slug) ?? null;
}
