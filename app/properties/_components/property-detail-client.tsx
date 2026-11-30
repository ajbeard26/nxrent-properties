"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Archive,
  ArrowLeft,
  ChevronRight,
  DoorOpen,
  FileSignature,
  FileText,
  LifeBuoy,
  Mail,
  Pencil,
  Phone,
  Plus,
  Receipt,
  ScrollText,
  Settings2,
  Trash2,
  Users,
} from "lucide-react";

import { AppShell } from "@/app/_components/app-shell";
import { WorkspaceEmptyState } from "@/app/_components/workspace-empty-state";
import { WorkspaceHubHeader } from "@/app/_components/workspace-hub-header";
import {
  WorkspaceHubChromeShell,
  WorkspaceHubKpiBand,
} from "@/app/_components/workspace-hub-primitives";
import { PROPERTIES_PORTAL_OWNER_NAV } from "@/lib/properties-owner-nav";
import { centsToDollarsInput, dollarsToCents, formatPropertyMoney } from "@/lib/properties-money";
import {
  PROPERTY_TICKET_CATEGORIES,
  PROPERTY_TICKET_PRIORITIES,
  PROPERTY_TICKET_STATUSES,
  propertyTicketCategoryLabel,
  propertyTicketPriorityLabel,
  propertyTicketStatusLabel,
} from "@/lib/properties-tickets";
import {
  WORKSPACE_BADGE_DANGER_CLASS,
  WORKSPACE_BADGE_INFO_CLASS,
  WORKSPACE_BADGE_NEUTRAL_CLASS,
  WORKSPACE_BADGE_SUCCESS_CLASS,
  WORKSPACE_BADGE_WARNING_CLASS,
  WORKSPACE_HUB_BTN_DANGER_COMPACT_CLASS,
  WORKSPACE_HUB_BTN_GHOST_CLASS,
  WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS,
  WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS,
  WORKSPACE_HUB_PAGE_CLASS,
  WORKSPACE_INPUT_CLASS,
  WORKSPACE_PANEL_CLASS,
  WORKSPACE_PANEL_PAD_CLASS,
  WORKSPACE_SKELETON_CLASS,
} from "@/lib/workspace-ui";

type UnitOccupant = {
  id: string;
  name: string;
  email: string;
  isPrimary: boolean;
};

type Unit = {
  id: string;
  name: string;
  type: string;
  occupancyStatus: string;
  askingRentCents: number;
  squareFeet: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  floorLabel: string | null;
  whatsIncluded: string | null;
  description: string | null;
  archivedAt: string | null;
  currentLease?: {
    id: string;
    status: string;
    agreedRentCents: number;
    startDate: string;
    endDate: string | null;
  } | null;
  occupants?: UnitOccupant[];
};

type UnitFormState = {
  name: string;
  type: string;
  occupancyStatus: string;
  askingRent: string;
  squareFeet: string;
  bedrooms: string;
  bathrooms: string;
  floorLabel: string;
  whatsIncluded: string;
  description: string;
};

const EMPTY_UNIT_FORM: UnitFormState = {
  name: "",
  type: "RESIDENTIAL",
  occupancyStatus: "VACANT",
  askingRent: "1500",
  squareFeet: "",
  bedrooms: "",
  bathrooms: "",
  floorLabel: "",
  whatsIncluded: "",
  description: "",
};

type LeaseTenant = {
  isPrimary: boolean;
  tenant: { id: string; name: string; email: string };
};

type LeaseAgreement = {
  id: string;
  title: string;
  status: string;
  lastActivityAt: string;
};

type Lease = {
  id: string;
  status: string;
  startDate: string;
  endDate: string | null;
  agreedRentCents: number;
  dueDay: number;
  balanceCents: number;
  unitId: string;
  unitName: string;
  tenants: LeaseTenant[];
  agreement?: LeaseAgreement | null;
};

type Property = {
  id: string;
  name: string;
  addressLine1: string;
  city: string;
  state: string;
  postalCode: string;
  type: string;
  status: string;
  units: Unit[];
  leases: Lease[];
};

type TenantLeaseLink = {
  id: string;
  status: string;
  unitName: string;
  isPrimary: boolean;
};

type TenantRow = {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  createdAt?: string;
  canSignIn?: boolean;
  hasActiveSession?: boolean;
  accessStatus?: "ready" | "invite_pending" | "not_invited" | string;
  pendingInvite?: { id: string; expiresAt: string; createdAt: string } | null;
  leases?: TenantLeaseLink[];
};

type PortalInfo = {
  portalDisplayName: string | null;
  portalUrl: string | null;
  tenantSignInUrl: string | null;
  portalConnectionStatus: string;
};

type FeeRow = {
  id: string;
  applicantName: string;
  applicantEmail: string;
  amountCents: number;
  status: string;
  unitName: string | null;
};

type TicketReply = {
  id: string;
  authorKind: string;
  body: string;
  createdAt: string;
};

type TicketAttachment = {
  id: string;
  fileName: string;
  url: string;
  mimeType?: string;
};

type TicketRow = {
  id: string;
  subject: string;
  body: string;
  category: string;
  categoryLabel?: string;
  priority: string;
  priorityLabel?: string;
  status: string;
  statusLabel?: string;
  unitName: string | null;
  tenantName: string | null;
  tenantEmail: string | null;
  leaseId: string;
  tenantId: string;
  replyCount: number;
  photoCount?: number;
  replies?: TicketReply[];
  attachments?: TicketAttachment[];
  createdAt: string;
  updatedAt: string;
};

type TabKey = "units" | "tenants" | "leases" | "tickets" | "money";

const UNIT_TYPES = [
  { value: "RESIDENTIAL", label: "Residential" },
  { value: "COMMERCIAL", label: "Commercial" },
  { value: "OTHER", label: "Other" },
] as const;

const OCCUPANCY = [
  { value: "VACANT", label: "Vacant" },
  { value: "OCCUPIED", label: "Occupied" },
  { value: "NOTICE", label: "On notice" },
] as const;

const LEASE_STATUSES = [
  { value: "DRAFT", label: "Draft" },
  { value: "ACTIVE", label: "Active" },
  { value: "ENDED", label: "Ended" },
] as const;

const LEDGER_TYPES = [
  { value: "CHARGE", label: "Charge" },
  { value: "PAYMENT", label: "Payment" },
  { value: "ADJUSTMENT", label: "Adjustment" },
] as const;

function fieldLabel(text: string) {
  return (
    <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
      {text}
    </span>
  );
}

function occupancyBadge(status: string) {
  if (status === "OCCUPIED") return WORKSPACE_BADGE_SUCCESS_CLASS;
  if (status === "NOTICE") return WORKSPACE_BADGE_WARNING_CLASS;
  return WORKSPACE_BADGE_NEUTRAL_CLASS;
}

function leaseStatusBadge(status: string) {
  if (status === "ACTIVE") return WORKSPACE_BADGE_SUCCESS_CLASS;
  if (status === "DRAFT") return WORKSPACE_BADGE_INFO_CLASS;
  if (status === "ENDED") return WORKSPACE_BADGE_WARNING_CLASS;
  return WORKSPACE_BADGE_NEUTRAL_CLASS;
}

function balanceBadge(cents: number) {
  if (cents > 0) return WORKSPACE_BADGE_DANGER_CLASS;
  if (cents < 0) return WORKSPACE_BADGE_INFO_CLASS;
  return WORKSPACE_BADGE_SUCCESS_CLASS;
}

function formatLeaseDate(iso: string | null | undefined) {
  if (!iso) return null;
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function dueDayLabel(day: number) {
  const n = Math.max(1, Math.min(31, Math.floor(day)));
  const suffix =
    n % 10 === 1 && n % 100 !== 11
      ? "st"
      : n % 10 === 2 && n % 100 !== 12
        ? "nd"
        : n % 10 === 3 && n % 100 !== 13
          ? "rd"
          : "th";
  return `${n}${suffix}`;
}

function agreementLabel(status: string) {
  if (status === "COMPLETED") return "Signed";
  if (status === "DRAFT") return "Agreement draft";
  if (status === "AWAITING" || status === "PARTIAL") return "Awaiting signature";
  return status.replace(/_/g, " ");
}

function accessBadge(status: string | undefined) {
  if (status === "ready") return WORKSPACE_BADGE_SUCCESS_CLASS;
  if (status === "invite_pending") return WORKSPACE_BADGE_WARNING_CLASS;
  return WORKSPACE_BADGE_NEUTRAL_CLASS;
}

function accessLabel(status: string | undefined) {
  if (status === "ready") return "Can sign in";
  if (status === "invite_pending") return "Invite pending";
  return "Not invited";
}

function feeBadge(status: string) {
  if (status === "PAID") return WORKSPACE_BADGE_SUCCESS_CLASS;
  if (status === "REQUESTED") return WORKSPACE_BADGE_WARNING_CLASS;
  return WORKSPACE_BADGE_NEUTRAL_CLASS;
}

function ticketStatusBadge(status: string) {
  if (status === "RESOLVED" || status === "CLOSED") return WORKSPACE_BADGE_SUCCESS_CLASS;
  if (status === "IN_PROGRESS") return WORKSPACE_BADGE_INFO_CLASS;
  return WORKSPACE_BADGE_WARNING_CLASS;
}

function ticketPriorityBadge(priority: string) {
  if (priority === "URGENT" || priority === "HIGH") return WORKSPACE_BADGE_DANGER_CLASS;
  if (priority === "LOW") return WORKSPACE_BADGE_NEUTRAL_CLASS;
  return WORKSPACE_BADGE_INFO_CLASS;
}

function agreementStatusBadge(status: string) {
  if (status === "COMPLETED") return WORKSPACE_BADGE_SUCCESS_CLASS;
  if (status === "AWAITING" || status === "PARTIAL") return WORKSPACE_BADGE_WARNING_CLASS;
  if (status === "DRAFT") return WORKSPACE_BADGE_INFO_CLASS;
  return WORKSPACE_BADGE_NEUTRAL_CLASS;
}

function occupancyLabel(status: string) {
  if (status === "OCCUPIED") return "Occupied";
  if (status === "NOTICE") return "On notice";
  return "Vacant";
}

function occupantSummary(occupants: UnitOccupant[] | undefined) {
  if (!occupants?.length) return null;
  const primary = occupants.find((o) => o.isPrimary) || occupants[0];
  const extras = occupants.length - 1;
  return extras > 0 ? `${primary.name} +${extras}` : primary.name;
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[parts.length - 1]?.[0] ?? ""}`.toUpperCase();
}

function unitTypeLabel(type: string) {
  const found = UNIT_TYPES.find((t) => t.value === type);
  return found?.label || type.replace(/_/g, " ");
}

function formatBedsBaths(bedrooms: number | null, bathrooms: number | null) {
  const parts: string[] = [];
  if (bedrooms != null) {
    parts.push(bedrooms === 0 ? "Studio" : `${trimNum(bedrooms)} bed`);
  }
  if (bathrooms != null) {
    parts.push(`${trimNum(bathrooms)} bath`);
  }
  return parts.join(" · ");
}

function trimNum(n: number) {
  return Number.isInteger(n) ? String(n) : String(n);
}

function unitSpecLine(u: Unit) {
  const parts: string[] = [];
  if (u.squareFeet != null && u.squareFeet > 0) {
    parts.push(`${u.squareFeet.toLocaleString()} sq ft`);
  }
  const bedsBaths = formatBedsBaths(u.bedrooms, u.bathrooms);
  if (bedsBaths) parts.push(bedsBaths);
  if (u.floorLabel?.trim()) parts.push(u.floorLabel.trim());
  return parts.join(" · ");
}

/** Common unit amenities / inclusions — stored as comma-separated `whatsIncluded`. */
const UNIT_AMENITY_PRESETS = [
  "Heat",
  "Water",
  "Electric",
  "Gas",
  "Trash",
  "Sewer",
  "Internet",
  "Cable TV",
  "Laundry in unit",
  "Laundry on-site",
  "Dishwasher",
  "Refrigerator",
  "Stove / range",
  "A/C",
  "Parking",
  "Garage",
  "Storage",
  "Yard",
  "Balcony / patio",
  "Pets allowed",
  "Snow removal",
  "Lawn care",
] as const;

function parseAmenities(raw: string | null | undefined): string[] {
  if (!raw?.trim()) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,;\n]+/)) {
    const item = part.trim().replace(/\s+/g, " ");
    if (!item) continue;
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function serializeAmenities(items: string[]): string {
  return items.map((s) => s.trim()).filter(Boolean).join(", ");
}

function toggleAmenity(current: string, label: string): string {
  const items = parseAmenities(current);
  const key = label.toLowerCase();
  const next = items.some((i) => i.toLowerCase() === key)
    ? items.filter((i) => i.toLowerCase() !== key)
    : [...items, label];
  return serializeAmenities(next);
}

function UnitAmenityChips({
  value,
  className = "",
  empty = null,
}: {
  value: string | null | undefined;
  className?: string;
  empty?: ReactNode;
}) {
  const items = parseAmenities(value);
  if (!items.length) return empty;
  return (
    <div className={`flex flex-wrap gap-1.5 ${className}`}>
      {items.map((item) => (
        <span
          key={item.toLowerCase()}
          className="inline-flex items-center rounded-full border border-slate-200/90 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600"
        >
          {item}
        </span>
      ))}
    </div>
  );
}

function UnitAmenitiesEditor({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  const selected = parseAmenities(value);
  const selectedKeys = new Set(selected.map((s) => s.toLowerCase()));
  const customItems = selected.filter(
    (item) =>
      !UNIT_AMENITY_PRESETS.some((preset) => preset.toLowerCase() === item.toLowerCase()),
  );
  const [customDraft, setCustomDraft] = useState("");

  function addCustom() {
    const label = customDraft.trim().replace(/\s+/g, " ");
    if (!label) return;
    onChange(toggleAmenity(serializeAmenities(selected), label));
    setCustomDraft("");
  }

  return (
    <div className="sm:col-span-2 lg:col-span-3">
      {fieldLabel("Amenities & what's included")}
      <p className="mb-2 text-xs text-slate-500">
        Tap to include utilities, appliances, parking, and other perks with the rent.
      </p>
      <div className="flex flex-wrap gap-1.5">
        {UNIT_AMENITY_PRESETS.map((preset) => {
          const on = selectedKeys.has(preset.toLowerCase());
          return (
            <button
              key={preset}
              type="button"
              aria-pressed={on}
              className={`inline-flex h-8 items-center rounded-full border px-3 text-[12px] font-semibold transition ${
                on
                  ? "border-blue-300 bg-blue-50 text-blue-700 ring-1 ring-blue-100"
                  : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
              }`}
              onClick={() => onChange(toggleAmenity(value, preset))}
            >
              {preset}
            </button>
          );
        })}
        {customItems.map((item) => (
          <button
            key={item.toLowerCase()}
            type="button"
            aria-pressed
            className="inline-flex h-8 items-center gap-1 rounded-full border border-blue-300 bg-blue-50 px-3 text-[12px] font-semibold text-blue-700 ring-1 ring-blue-100"
            onClick={() => onChange(toggleAmenity(value, item))}
            title="Remove"
          >
            {item}
            <span aria-hidden>×</span>
          </button>
        ))}
      </div>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          className={WORKSPACE_INPUT_CLASS}
          placeholder="Add custom amenity…"
          value={customDraft}
          onChange={(e) => setCustomDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            addCustom();
          }}
        />
        <button
          type="button"
          className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
          disabled={!customDraft.trim()}
          onClick={addCustom}
        >
          Add
        </button>
      </div>
      {selected.length ? (
        <p className="mt-2 text-xs text-slate-500">{selected.length} included</p>
      ) : null}
    </div>
  );
}

function unitFormFromUnit(u: Unit): UnitFormState {
  return {
    name: u.name,
    type: u.type,
    occupancyStatus: u.occupancyStatus,
    askingRent: centsToDollarsInput(u.askingRentCents),
    squareFeet: u.squareFeet != null ? String(u.squareFeet) : "",
    bedrooms: u.bedrooms != null ? trimNum(u.bedrooms) : "",
    bathrooms: u.bathrooms != null ? trimNum(u.bathrooms) : "",
    floorLabel: u.floorLabel || "",
    whatsIncluded: u.whatsIncluded || "",
    description: u.description || "",
  };
}

function unitDetailsPayload(form: UnitFormState) {
  return {
    squareFeet: form.squareFeet.trim() === "" ? null : form.squareFeet.trim(),
    bedrooms: form.bedrooms.trim() === "" ? null : form.bedrooms.trim(),
    bathrooms: form.bathrooms.trim() === "" ? null : form.bathrooms.trim(),
    floorLabel: form.floorLabel.trim() || null,
    whatsIncluded: form.whatsIncluded.trim() || null,
    description: form.description.trim() || null,
  };
}

function UnitDetailFields({
  form,
  onChange,
  showOccupancy = false,
}: {
  form: UnitFormState;
  onChange: (patch: Partial<UnitFormState>) => void;
  showOccupancy?: boolean;
}) {
  return (
    <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <label className="block sm:col-span-2 lg:col-span-3">
        {fieldLabel("Name")}
        <input
          className={WORKSPACE_INPUT_CLASS}
          placeholder="e.g. Upstairs apartment"
          value={form.name}
          onChange={(e) => onChange({ name: e.target.value })}
        />
      </label>
      <label className="block">
        {fieldLabel("Type")}
        <select
          className={WORKSPACE_INPUT_CLASS}
          value={form.type}
          onChange={(e) => onChange({ type: e.target.value })}
        >
          {UNIT_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        {fieldLabel("Asking rent ($ / mo)")}
        <input
          className={WORKSPACE_INPUT_CLASS}
          inputMode="decimal"
          value={form.askingRent}
          onChange={(e) => onChange({ askingRent: e.target.value })}
        />
      </label>
      {showOccupancy ? (
        <label className="block">
          {fieldLabel("Status")}
          <select
            className={WORKSPACE_INPUT_CLASS}
            value={form.occupancyStatus}
            onChange={(e) => onChange({ occupancyStatus: e.target.value })}
          >
            {OCCUPANCY.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <label className="block">
          {fieldLabel("Floor / suite")}
          <input
            className={WORKSPACE_INPUT_CLASS}
            placeholder="e.g. 2nd floor"
            value={form.floorLabel}
            onChange={(e) => onChange({ floorLabel: e.target.value })}
          />
        </label>
      )}
      <label className="block">
        {fieldLabel("Square feet")}
        <input
          className={WORKSPACE_INPUT_CLASS}
          inputMode="numeric"
          placeholder="e.g. 1200"
          value={form.squareFeet}
          onChange={(e) => onChange({ squareFeet: e.target.value })}
        />
      </label>
      <label className="block">
        {fieldLabel("Bedrooms")}
        <input
          className={WORKSPACE_INPUT_CLASS}
          inputMode="decimal"
          placeholder="0 = studio"
          value={form.bedrooms}
          onChange={(e) => onChange({ bedrooms: e.target.value })}
        />
      </label>
      <label className="block">
        {fieldLabel("Bathrooms")}
        <input
          className={WORKSPACE_INPUT_CLASS}
          inputMode="decimal"
          placeholder="e.g. 1.5"
          value={form.bathrooms}
          onChange={(e) => onChange({ bathrooms: e.target.value })}
        />
      </label>
      {showOccupancy ? (
        <label className="block">
          {fieldLabel("Floor / suite")}
          <input
            className={WORKSPACE_INPUT_CLASS}
            placeholder="e.g. 2nd floor"
            value={form.floorLabel}
            onChange={(e) => onChange({ floorLabel: e.target.value })}
          />
        </label>
      ) : null}
      <UnitAmenitiesEditor
        value={form.whatsIncluded}
        onChange={(whatsIncluded) => onChange({ whatsIncluded })}
      />
      <label className="block sm:col-span-2 lg:col-span-3">
        {fieldLabel("Details / notes")}
        <textarea
          className={`${WORKSPACE_INPUT_CLASS} min-h-[88px] resize-y`}
          placeholder="Layout, appliances, access notes, listing copy…"
          value={form.description}
          onChange={(e) => onChange({ description: e.target.value })}
        />
      </label>
    </div>
  );
}

export function PropertyDetailClient({ propertyId }: { propertyId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<TabKey>(() => {
    const t = searchParams.get("tab");
    if (t === "tickets" || t === "tenants" || t === "leases" || t === "money" || t === "units") {
      return t;
    }
    return "units";
  });
  const [property, setProperty] = useState<Property | null>(null);
  const [tenants, setTenants] = useState<TenantRow[]>([]);
  const [portal, setPortal] = useState<PortalInfo | null>(null);
  const [fees, setFees] = useState<FeeRow[]>([]);
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(
    () => searchParams.get("ticket")?.trim() || null,
  );
  const deepLinkedTicket = useRef(false);
  const [ticketReply, setTicketReply] = useState("");
  const [lastInvite, setLastInvite] = useState<{
    tenantName: string;
    token: string;
    inviteUrl: string | null;
    expiresAt: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [composer, setComposer] = useState<string | null>(null);
  const [editingUnitId, setEditingUnitId] = useState<string | null>(null);
  const [unitForm, setUnitForm] = useState<UnitFormState>(EMPTY_UNIT_FORM);
  const [unitEditForm, setUnitEditForm] = useState<UnitFormState>(EMPTY_UNIT_FORM);
  const [selectedTenantId, setSelectedTenantId] = useState<string | null>(null);
  const [tenantEditForm, setTenantEditForm] = useState({ name: "", phone: "" });
  const [editingTenantProfile, setEditingTenantProfile] = useState(false);
  const [leaseForm, setLeaseForm] = useState({
    unitId: "",
    tenantIds: [] as string[],
    startDate: new Date().toISOString().slice(0, 10),
    endDate: "",
    agreedRent: "1500",
    dueDay: "1",
    status: "ACTIVE",
  });
  const [tenantForm, setTenantForm] = useState({ name: "", email: "", phone: "" });
  const [noticeForm, setNoticeForm] = useState({ leaseId: "", title: "", body: "" });
  const [ledgerForm, setLedgerForm] = useState({
    leaseId: "",
    type: "CHARGE",
    amount: "1500",
    description: "Monthly rent",
  });
  const [feeForm, setFeeForm] = useState({
    applicantName: "",
    applicantEmail: "",
    amount: "50",
    unitId: "",
    note: "",
  });
  const [ticketForm, setTicketForm] = useState({
    leaseId: "",
    tenantId: "",
    subject: "",
    body: "",
    category: "MAINTENANCE",
    priority: "NORMAL",
  });

  const load = useCallback(async () => {
    setError("");
    try {
      const [propRes, tenantRes, feeRes, ticketRes] = await Promise.all([
        fetch(`/api/properties/${propertyId}`, { cache: "no-store" }),
        fetch("/api/properties/tenants", { cache: "no-store" }),
        fetch(`/api/properties/application-fees?propertyId=${encodeURIComponent(propertyId)}`, {
          cache: "no-store",
        }),
        fetch(
          `/api/properties/tickets?propertyId=${encodeURIComponent(propertyId)}&status=ALL`,
          { cache: "no-store" },
        ),
      ]);
      if (propRes.status === 401) {
        router.push("/p/owner/login?next=/properties");
        return;
      }
      const propJson = await propRes.json().catch(() => ({}));
      if (!propRes.ok) {
        setError(propJson.error || "Unable to load property");
        setProperty(null);
        return;
      }
      setProperty(propJson.property);
      if (tenantRes.ok) {
        const tJson = await tenantRes.json();
        setTenants(tJson.tenants || []);
        setPortal(tJson.portal || null);
      }
      if (feeRes.ok) {
        const feeJson = await feeRes.json();
        setFees(feeJson.fees || []);
      }
      if (ticketRes.ok) {
        const ticketJson = await ticketRes.json();
        setTickets(ticketJson.tickets || []);
      }
    } finally {
      setLoading(false);
    }
  }, [propertyId, router]);

  useEffect(() => {
    void load();
  }, [load]);

  const activeUnits = useMemo(
    () => (property?.units || []).filter((u) => !u.archivedAt),
    [property],
  );
  const activeLeases = useMemo(
    () => (property?.leases || []).filter((l) => l.status !== "ARCHIVED"),
    [property],
  );
  const vacantCount = useMemo(
    () =>
      activeUnits.filter(
        (u) => u.occupancyStatus === "VACANT" && !(u.currentLease?.status === "ACTIVE"),
      ).length,
    [activeUnits],
  );
  const occupiedCount = useMemo(
    () => activeUnits.length - vacantCount,
    [activeUnits.length, vacantCount],
  );
  const openFees = useMemo(
    () => fees.filter((f) => f.status === "REQUESTED" || f.status === "DRAFT").length,
    [fees],
  );
  const openTickets = useMemo(
    () => tickets.filter((t) => t.status === "OPEN" || t.status === "IN_PROGRESS").length,
    [tickets],
  );
  const selectedTicket = useMemo(
    () => tickets.find((t) => t.id === selectedTicketId) || null,
    [tickets, selectedTicketId],
  );
  const selectedTenant = useMemo(
    () => tenants.find((t) => t.id === selectedTenantId) || null,
    [tenants, selectedTenantId],
  );
  const propertyLeaseIds = useMemo(
    () => new Set(activeLeases.map((l) => l.id)),
    [activeLeases],
  );

  function openTenantDetail(tenant: TenantRow) {
    setSelectedTenantId(tenant.id);
    setTenantEditForm({ name: tenant.name, phone: tenant.phone || "" });
    setEditingTenantProfile(false);
    setComposer(null);
  }

  function closeTenantDetail() {
    setSelectedTenantId(null);
    setEditingTenantProfile(false);
  }

  useEffect(() => {
    if (!selectedTenantId) return;
    if (!tenants.some((t) => t.id === selectedTenantId)) {
      closeTenantDetail();
    }
  }, [tenants, selectedTenantId]);

  const ticketLeaseTenants = useMemo(() => {
    const lease = activeLeases.find((l) => l.id === ticketForm.leaseId);
    return lease?.tenants.map((t) => t.tenant) || [];
  }, [activeLeases, ticketForm.leaseId]);

  function flash(msg: string) {
    setMessage(msg);
    setError("");
  }

  function openComposer(kind: string) {
    if (kind === "unit") setUnitForm(EMPTY_UNIT_FORM);
    setComposer(kind);
    setError("");
  }

  async function addUnit() {
    const askingRentCents = dollarsToCents(unitForm.askingRent);
    if (!unitForm.name.trim()) return setError("Unit name is required.");
    if (askingRentCents == null) return setError("Enter asking rent in dollars (e.g. 1500).");
    setBusy("unit");
    try {
      const res = await fetch(`/api/properties/${propertyId}/units`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: unitForm.name.trim(),
          type: unitForm.type,
          occupancyStatus: unitForm.occupancyStatus,
          askingRentCents,
          ...unitDetailsPayload(unitForm),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to add unit");
      setUnitForm(EMPTY_UNIT_FORM);
      setComposer(null);
      flash("Unit added.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to add unit");
    } finally {
      setBusy(null);
    }
  }

  async function saveUnitDetails(unitId: string, form: UnitFormState, opts?: { close?: boolean }) {
    if (!form.name.trim()) {
      setError("Unit name is required.");
      return false;
    }
    const askingRentCents = dollarsToCents(form.askingRent);
    if (askingRentCents == null) {
      setError("Enter a valid asking rent in dollars.");
      return false;
    }
    setBusy(`unit-${unitId}`);
    try {
      const res = await fetch(`/api/properties/units/${unitId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          type: form.type,
          occupancyStatus: form.occupancyStatus,
          askingRentCents,
          ...unitDetailsPayload(form),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to update unit");
      flash("Unit details saved.");
      if (opts?.close !== false) setEditingUnitId(null);
      await load();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to update unit");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function removeUnit(unit: Unit) {
    if (!window.confirm(`Remove unit “${unit.name}”? It will be archived. Lease history is kept.`)) return;
    setBusy(`unit-${unit.id}`);
    try {
      const res = await fetch(`/api/properties/units/${unit.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archive: true }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to remove unit");
      flash("Unit removed.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to remove unit");
    } finally {
      setBusy(null);
    }
  }

  async function removeLease(lease: Lease) {
    if (!window.confirm(`Remove lease on “${lease.unitName}”? Ledger history is kept.`)) return;
    setBusy(`lease-${lease.id}`);
    try {
      const res = await fetch(`/api/properties/leases/${lease.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archive: true }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to remove lease");
      flash("Lease removed.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to remove lease");
    } finally {
      setBusy(null);
    }
  }

  async function setLeaseStatus(leaseId: string, status: string) {
    setBusy(`lease-${leaseId}`);
    try {
      const res = await fetch(`/api/properties/leases/${leaseId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to update lease");
      flash("Lease updated.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to update lease");
    } finally {
      setBusy(null);
    }
  }

  async function addTenant() {
    if (!tenantForm.name.trim() || !tenantForm.email.trim()) {
      return setError("Tenant name and email are required.");
    }
    setBusy("tenant");
    try {
      const res = await fetch("/api/properties/tenants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: tenantForm.name.trim(),
          email: tenantForm.email.trim(),
          phone: tenantForm.phone.trim() || undefined,
          createInvite: true,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to add tenant");
      setTenantForm({ name: "", email: "", phone: "" });
      setComposer(null);
      if (json.invite?.token) {
        setLastInvite({
          tenantName: json.tenant?.name || tenantForm.name,
          token: json.invite.token,
          inviteUrl: json.invite.inviteUrl || null,
          expiresAt: json.invite.expiresAt,
        });
        flash(
          json.invite.inviteUrl
            ? "Tenant created. Copy the invite link below."
            : "Tenant created. Copy the invite token below, or set a tenant sign-in URL in Settings.",
        );
      } else {
        flash("Tenant created.");
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to add tenant");
    } finally {
      setBusy(null);
    }
  }

  async function tenantAction(
    tenant: TenantRow,
    action: "invite" | "resend_invite" | "revoke_sessions" | "remove",
  ) {
    if (action === "remove" && !window.confirm(`Remove tenant “${tenant.name}”? Login access will be revoked.`)) {
      return;
    }
    if (action === "revoke_sessions" && !window.confirm(`Sign ${tenant.name} out of all portal sessions?`)) {
      return;
    }
    setBusy(`tenant-${tenant.id}-${action}`);
    try {
      const res = await fetch(`/api/properties/tenants/${tenant.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, sendEmail: true }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to update tenant access");
      if (json.invite?.token) {
        setLastInvite({
          tenantName: tenant.name,
          token: json.invite.token,
          inviteUrl: json.invite.inviteUrl || null,
          expiresAt: json.invite.expiresAt,
        });
        flash(
          json.emailed
            ? `Invite sent to ${tenant.email}.`
            : `Invite ready for ${tenant.name}. Copy the link below.`,
        );
      } else if (action === "revoke_sessions") {
        flash(`Signed out ${json.revoked ?? 0} session(s).`);
      } else if (action === "remove") {
        flash("Tenant removed.");
        setLastInvite(null);
        if (selectedTenantId === tenant.id) closeTenantDetail();
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to update tenant access");
    } finally {
      setBusy(null);
    }
  }

  async function saveTenantProfile(tenantId: string) {
    if (!tenantEditForm.name.trim()) {
      setError("Tenant name is required.");
      return;
    }
    setBusy(`tenant-${tenantId}-update`);
    try {
      const res = await fetch(`/api/properties/tenants/${tenantId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update",
          name: tenantEditForm.name.trim(),
          phone: tenantEditForm.phone.trim() || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to save tenant");
      flash("Tenant profile saved.");
      setEditingTenantProfile(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save tenant");
    } finally {
      setBusy(null);
    }
  }

  async function copyText(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      flash(`${label} copied.`);
    } catch {
      setError(`Could not copy ${label.toLowerCase()}.`);
    }
  }

  async function addLease() {
    const agreedRentCents = dollarsToCents(leaseForm.agreedRent);
    if (!leaseForm.unitId) return setError("Select a unit for the lease.");
    if (agreedRentCents == null) return setError("Enter agreed rent in dollars (e.g. 1500).");
    setBusy("lease");
    try {
      const res = await fetch("/api/properties/leases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          unitId: leaseForm.unitId,
          startDate: leaseForm.startDate,
          endDate: leaseForm.endDate || undefined,
          agreedRentCents,
          dueDay: Number(leaseForm.dueDay),
          status: leaseForm.status,
          tenantIds: leaseForm.tenantIds,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to create lease");
      const createdId = typeof json.lease?.id === "string" ? json.lease.id : "";
      const openAgreement = Boolean(leaseForm.tenantIds.length) && Boolean(createdId);
      setLeaseForm({
        unitId: "",
        tenantIds: [],
        startDate: new Date().toISOString().slice(0, 10),
        endDate: "",
        agreedRent: "1500",
        dueDay: "1",
        status: "ACTIVE",
      });
      setComposer(null);
      if (openAgreement) {
        flash("Lease created — opening agreement…");
        router.push(`/agreements/new?propertyLeaseId=${encodeURIComponent(createdId)}`);
        return;
      }
      flash("Lease created. Add an agreement when you're ready to send for signature.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to create lease");
    } finally {
      setBusy(null);
    }
  }

  async function addLedger() {
    const amountCents = dollarsToCents(ledgerForm.amount);
    if (!ledgerForm.leaseId) return setError("Select a lease.");
    if (amountCents == null || amountCents === 0) return setError("Enter an amount in dollars.");
    setBusy("ledger");
    try {
      const res = await fetch(`/api/properties/leases/${ledgerForm.leaseId}/ledger`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: ledgerForm.type,
          amountCents,
          description: ledgerForm.description.trim() || ledgerForm.type,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to add ledger entry");
      flash(`Ledger updated. Balance ${formatPropertyMoney(json.balanceCents ?? 0)}.`);
      setComposer(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to add ledger entry");
    } finally {
      setBusy(null);
    }
  }

  async function publishNotice() {
    if (!noticeForm.leaseId || !noticeForm.title.trim() || !noticeForm.body.trim()) {
      return setError("Lease, title, and body are required.");
    }
    setBusy("notice");
    try {
      const res = await fetch("/api/properties/notices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...noticeForm, publish: true }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to publish notice");
      setNoticeForm({ leaseId: "", title: "", body: "" });
      setComposer(null);
      flash(`Notice published. Queued emails: ${json.queued ?? 0}.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to publish notice");
    } finally {
      setBusy(null);
    }
  }

  async function requestFee() {
    const amountCents = dollarsToCents(feeForm.amount);
    if (!feeForm.applicantName.trim() || !feeForm.applicantEmail.trim()) {
      return setError("Applicant name and email are required.");
    }
    if (amountCents == null || amountCents <= 0) return setError("Enter the fee amount in dollars.");
    setBusy("fee");
    try {
      const res = await fetch("/api/properties/application-fees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyId,
          unitId: feeForm.unitId || undefined,
          applicantName: feeForm.applicantName.trim(),
          applicantEmail: feeForm.applicantEmail.trim(),
          amountCents,
          note: feeForm.note.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to request fee");
      setFeeForm({ applicantName: "", applicantEmail: "", amount: "50", unitId: "", note: "" });
      setComposer(null);
      flash("Application fee requested.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to request fee");
    } finally {
      setBusy(null);
    }
  }

  async function updateFee(feeId: string, action: "mark_paid" | "waive" | "cancel") {
    setBusy(`fee-${feeId}`);
    try {
      const res = await fetch(`/api/properties/application-fees/${feeId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to update fee");
      flash(action === "mark_paid" ? "Fee marked paid." : action === "waive" ? "Fee waived." : "Fee cancelled.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to update fee");
    } finally {
      setBusy(null);
    }
  }

  async function openTicketDetail(ticketId: string) {
    setSelectedTicketId(ticketId);
    setTicketReply("");
    setBusy(`ticket-load-${ticketId}`);
    try {
      const res = await fetch(`/api/properties/tickets/${ticketId}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to load ticket");
      const detail = json.ticket as TicketRow;
      setTickets((prev) => {
        const others = prev.filter((t) => t.id !== detail.id);
        return [detail, ...others].sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        );
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load ticket");
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => {
    if (loading || deepLinkedTicket.current) return;
    const ticketId = searchParams.get("ticket")?.trim();
    if (!ticketId) return;
    deepLinkedTicket.current = true;
    setTab("tickets");
    void openTicketDetail(ticketId);
    // Deep-link from tickets inbox — once after first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  async function createTicket() {
    if (!ticketForm.leaseId) return setError("Select a lease.");
    if (!ticketForm.tenantId) return setError("Select the tenant who reported this.");
    if (!ticketForm.subject.trim() || !ticketForm.body.trim()) {
      return setError("Subject and details are required.");
    }
    setBusy("ticket");
    try {
      const res = await fetch("/api/properties/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ticketForm),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to create ticket");
      setTicketForm({
        leaseId: "",
        tenantId: "",
        subject: "",
        body: "",
        category: "MAINTENANCE",
        priority: "NORMAL",
      });
      setComposer(null);
      flash("Ticket logged.");
      await load();
      if (json.ticket?.id) void openTicketDetail(json.ticket.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to create ticket");
    } finally {
      setBusy(null);
    }
  }

  async function updateTicketStatus(ticketId: string, status: string) {
    setBusy(`ticket-${ticketId}`);
    try {
      const res = await fetch(`/api/properties/tickets/${ticketId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to update ticket");
      flash(`Ticket marked ${propertyTicketStatusLabel(status).toLowerCase()}.`);
      if (json.ticket) {
        setTickets((prev) => prev.map((t) => (t.id === ticketId ? { ...t, ...json.ticket } : t)));
      } else {
        await load();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to update ticket");
    } finally {
      setBusy(null);
    }
  }

  async function replyToTicket() {
    if (!selectedTicketId) return;
    if (!ticketReply.trim()) return setError("Write a reply first.");
    setBusy(`ticket-reply-${selectedTicketId}`);
    try {
      const res = await fetch(`/api/properties/tickets/${selectedTicketId}/replies`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: ticketReply.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to send reply");
      setTicketReply("");
      flash("Reply sent.");
      if (json.ticket) {
        setTickets((prev) =>
          prev.map((t) => (t.id === selectedTicketId ? { ...t, ...json.ticket } : t)),
        );
      } else {
        await openTicketDetail(selectedTicketId);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to send reply");
    } finally {
      setBusy(null);
    }
  }

  async function archiveProperty() {
    if (!window.confirm("Archive this property? History is preserved.")) return;
    setBusy("archive");
    try {
      const res = await fetch(`/api/properties/${propertyId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archive: true }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || "Unable to archive");
      }
      router.push("/properties");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to archive");
      setBusy(null);
    }
  }

  function toggleLeaseTenant(id: string) {
    setLeaseForm((prev) => ({
      ...prev,
      tenantIds: prev.tenantIds.includes(id)
        ? prev.tenantIds.filter((x) => x !== id)
        : [...prev.tenantIds, id],
    }));
  }

  const tabs: Array<{ key: TabKey; label: string; icon: typeof DoorOpen; count: number }> = [
    { key: "units", label: "Units", icon: DoorOpen, count: activeUnits.length },
    { key: "tenants", label: "Tenants", icon: Users, count: tenants.length },
    { key: "leases", label: "Leases", icon: ScrollText, count: activeLeases.length },
    { key: "tickets", label: "Tickets", icon: LifeBuoy, count: openTickets },
    { key: "money", label: "Fees & notices", icon: Receipt, count: openFees },
  ];

  const primaryAction =
    tab === "units"
      ? { label: "Add unit", onClick: () => openComposer("unit") }
      : tab === "tenants"
        ? { label: "Add tenant", onClick: () => openComposer("tenant") }
        : tab === "leases"
          ? { label: "Add lease", onClick: () => openComposer("lease") }
          : tab === "tickets"
            ? { label: "Log ticket", onClick: () => openComposer("ticket") }
            : { label: "Request fee", onClick: () => openComposer("fee") };

  return (
    <AppShell
      role="owner"
      navItems={PROPERTIES_PORTAL_OWNER_NAV}
      activeHref="/properties"
      shellVariant="properties"
    >
      <div className="ambient-stage owner-tenant-workspace">
        <div className={WORKSPACE_HUB_PAGE_CLASS}>
          <WorkspaceHubChromeShell>
            <WorkspaceHubHeader
              kicker="Properties"
              title={property?.name || (loading ? "Loading…" : "Property")}
              subtitle={
                property
                  ? `${property.addressLine1}, ${property.city}, ${property.state} ${property.postalCode}`
                  : "Building detail"
              }
              actions={
                <div className="flex flex-wrap gap-2">
                  <Link href="/properties" className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}>
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
                    Portfolio
                  </Link>
                  <Link href="/properties/settings" className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}>
                    <Settings2 className="h-3.5 w-3.5" aria-hidden />
                    Portal
                  </Link>
                  <button
                    type="button"
                    className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                    onClick={primaryAction.onClick}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden />
                    {primaryAction.label}
                  </button>
                  <button
                    type="button"
                    className={WORKSPACE_HUB_BTN_DANGER_COMPACT_CLASS}
                    disabled={busy === "archive"}
                    onClick={() => void archiveProperty()}
                  >
                    <Archive className="h-3.5 w-3.5" aria-hidden />
                    Archive
                  </button>
                </div>
              }
            />
            <WorkspaceHubKpiBand
              loading={loading}
              items={[
                {
                  key: "units",
                  icon: DoorOpen,
                  label: "Units",
                  value: String(activeUnits.length),
                  sub:
                    activeUnits.length === 0
                      ? "No units"
                      : occupiedCount === 0
                        ? "All vacant"
                        : vacantCount === 0
                          ? "Fully occupied"
                          : `${occupiedCount} occupied · ${vacantCount} vacant`,
                },
                {
                  key: "tenants",
                  icon: Users,
                  label: "Tenants",
                  value: String(tenants.length),
                  sub: `${tenants.filter((t) => t.accessStatus === "ready").length} can sign in`,
                },
                {
                  key: "leases",
                  icon: ScrollText,
                  label: "Active leases",
                  value: String(activeLeases.filter((l) => l.status === "ACTIVE").length),
                },
                {
                  key: "tickets",
                  icon: LifeBuoy,
                  label: "Open tickets",
                  value: String(openTickets),
                },
              ]}
            />
            <nav className="nx-workspace-hub-sections mt-1" aria-label="Property sections">
              {tabs.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.key}
                    type="button"
                    className={`nx-workspace-hub-section${tab === item.key ? " is-active" : ""}`}
                    onClick={() => {
                      setTab(item.key);
                      setComposer(null);
                      if (item.key !== "tenants") closeTenantDetail();
                    }}
                  >
                    <Icon className="nx-workspace-hub-section__icon" aria-hidden />
                    {item.label}
                    <span className="ml-1 text-slate-400">({item.count})</span>
                  </button>
                );
              })}
            </nav>
          </WorkspaceHubChromeShell>

          {error ? (
            <p className="mb-3 rounded-[12px] border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </p>
          ) : null}
          {message ? (
            <p className="mb-3 rounded-[12px] border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              {message}
            </p>
          ) : null}

          {loading && !property ? (
            <div className={`${WORKSPACE_PANEL_CLASS} ${WORKSPACE_PANEL_PAD_CLASS} space-y-3`}>
              <div className={`${WORKSPACE_SKELETON_CLASS} h-12`} />
              <div className={`${WORKSPACE_SKELETON_CLASS} h-28`} />
            </div>
          ) : (
            <div className={`${WORKSPACE_PANEL_CLASS} ${WORKSPACE_PANEL_PAD_CLASS}`}>
              {/* Units */}
              {tab === "units" ? (
                <div className="space-y-3">
                  {composer === "unit" ? (
                    <div className="rounded-[12px] border border-dashed border-slate-300 bg-slate-50/70 p-4">
                      <p className="text-sm font-semibold text-slate-900">New unit</p>
                      <p className="mt-0.5 text-sm text-slate-500">
                        Size, beds/baths, what’s included, and notes are optional — add what you know.
                      </p>
                      <UnitDetailFields
                        form={unitForm}
                        onChange={(patch) => setUnitForm((p) => ({ ...p, ...patch }))}
                      />
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                          disabled={busy === "unit"}
                          onClick={() => void addUnit()}
                        >
                          {busy === "unit" ? "Saving…" : "Save unit"}
                        </button>
                        <button
                          type="button"
                          className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                          onClick={() => {
                            setComposer(null);
                            setUnitForm(EMPTY_UNIT_FORM);
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {activeUnits.length === 0 ? (
                    <WorkspaceEmptyState
                      icon={DoorOpen}
                      title="No units yet"
                      description="Add residential or commercial units. Asking rent stays on the unit; agreed rent is set on the lease."
                      action={
                        <button
                          type="button"
                          className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                          onClick={() => openComposer("unit")}
                        >
                          Add unit
                        </button>
                      }
                    />
                  ) : (
                    <ul className="grid gap-3">
                      {activeUnits.map((u) => {
                        const occupants = u.occupants || [];
                        const primary = occupants.find((o) => o.isPrimary) || occupants[0] || null;
                        const who = occupantSummary(occupants);
                        const leaseActive = u.currentLease?.status === "ACTIVE";
                        const status = leaseActive ? "OCCUPIED" : u.occupancyStatus;
                        const isEditing = editingUnitId === u.id;
                        const rentShown = leaseActive
                          ? u.currentLease?.agreedRentCents ?? u.askingRentCents
                          : u.askingRentCents;
                        const specs = unitSpecLine(u);
                        return (
                          <li
                            key={u.id}
                            className={`overflow-hidden rounded-[12px] border bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${
                              status === "OCCUPIED"
                                ? "border-emerald-200/80"
                                : status === "NOTICE"
                                  ? "border-amber-200/80"
                                  : "border-slate-200"
                            }`}
                          >
                            <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:justify-between sm:gap-5">
                              <div className="flex min-w-0 flex-1 items-start gap-3">
                                {primary ? (
                                  <div
                                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-sm font-bold text-emerald-700 ring-1 ring-emerald-100"
                                    aria-hidden
                                  >
                                    {initials(primary.name)}
                                  </div>
                                ) : (
                                  <div
                                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-50 text-slate-400 ring-1 ring-slate-200"
                                    aria-hidden
                                  >
                                    <DoorOpen className="h-4 w-4" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <h3 className="text-base font-semibold text-slate-900">{u.name}</h3>
                                    <span className={occupancyBadge(status)}>{occupancyLabel(status)}</span>
                                    <span className={WORKSPACE_BADGE_NEUTRAL_CLASS}>
                                      {unitTypeLabel(u.type)}
                                    </span>
                                  </div>
                                  {specs ? (
                                    <p className="mt-1.5 text-sm font-medium text-slate-700">{specs}</p>
                                  ) : null}
                                  <UnitAmenityChips value={u.whatsIncluded} className="mt-2" />
                                  {u.description?.trim() ? (
                                    <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-slate-500">
                                      {u.description.trim()}
                                    </p>
                                  ) : null}
                                  {who && primary ? (
                                    <div className="mt-2">
                                      <p className="text-sm font-medium text-slate-900">{who}</p>
                                      <p className="truncate text-sm text-slate-500">{primary.email}</p>
                                    </div>
                                  ) : !specs && !u.whatsIncluded?.trim() && !u.description?.trim() ? (
                                    <p className="mt-1.5 text-sm text-slate-500">
                                      Ready to lease — edit to add size, what’s included, and notes.
                                    </p>
                                  ) : !who ? (
                                    <p className="mt-1.5 text-sm text-slate-500">
                                      Ready to lease — add a tenant lease to fill this unit.
                                    </p>
                                  ) : null}
                                </div>
                              </div>

                              <div className="flex shrink-0 flex-col gap-3 sm:items-end">
                                <div className="text-left sm:text-right">
                                  <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                                    {leaseActive ? "Lease rent" : "Asking rent"}
                                  </p>
                                  <p className="text-lg font-semibold tabular-nums text-slate-900">
                                    {formatPropertyMoney(rentShown)}
                                    <span className="text-sm font-medium text-slate-500">/mo</span>
                                  </p>
                                  {leaseActive && u.askingRentCents !== rentShown ? (
                                    <p className="text-xs text-slate-400">
                                      Asking {formatPropertyMoney(u.askingRentCents)}/mo
                                    </p>
                                  ) : null}
                                </div>
                                <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                                  {leaseActive ? (
                                    <button
                                      type="button"
                                      className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                                      onClick={() => {
                                        setTab("leases");
                                        setComposer(null);
                                        setEditingUnitId(null);
                                      }}
                                    >
                                      View lease
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                                      onClick={() => {
                                        setLeaseForm((p) => ({
                                          ...p,
                                          unitId: u.id,
                                          agreedRent: centsToDollarsInput(u.askingRentCents),
                                        }));
                                        setTab("leases");
                                        openComposer("lease");
                                        setEditingUnitId(null);
                                      }}
                                    >
                                      Add lease
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                                    aria-expanded={isEditing}
                                    onClick={() => {
                                      if (isEditing) {
                                        setEditingUnitId(null);
                                        return;
                                      }
                                      setUnitEditForm(unitFormFromUnit(u));
                                      setEditingUnitId(u.id);
                                    }}
                                  >
                                    <Pencil className="h-3.5 w-3.5" aria-hidden />
                                    {isEditing ? "Close" : "Edit details"}
                                  </button>
                                </div>
                              </div>
                            </div>

                            {isEditing ? (
                              <div className="border-t border-slate-100 bg-slate-50/80 px-4 py-4">
                                <p className="text-sm font-semibold text-slate-900">Unit details</p>
                                <p className="mt-0.5 text-sm text-slate-500">
                                  Square footage, beds/baths, what’s included, and notes for listings or leases.
                                </p>
                                {leaseActive ? (
                                  <p className="mt-2 text-xs text-slate-500">
                                    Occupancy follows the active lease. Status in the form is kept for when the lease ends.
                                  </p>
                                ) : null}
                                <UnitDetailFields
                                  form={unitEditForm}
                                  showOccupancy={!leaseActive}
                                  onChange={(patch) => setUnitEditForm((p) => ({ ...p, ...patch }))}
                                />
                                <div className="mt-3 flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                                    disabled={busy === `unit-${u.id}`}
                                    onClick={() => void saveUnitDetails(u.id, unitEditForm)}
                                  >
                                    {busy === `unit-${u.id}` ? "Saving…" : "Save details"}
                                  </button>
                                  <button
                                    type="button"
                                    className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                                    onClick={() => setEditingUnitId(null)}
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    className={WORKSPACE_HUB_BTN_DANGER_COMPACT_CLASS}
                                    disabled={busy === `unit-${u.id}`}
                                    onClick={() => void removeUnit(u)}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                                    Remove
                                  </button>
                                </div>
                              </div>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ) : null}

              {/* Tenants */}
              {tab === "tenants" ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-slate-200 bg-slate-50/70 px-3 py-3">
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                        Tenant portal
                      </p>
                      {portal?.tenantSignInUrl ? (
                        <a
                          href={portal.tenantSignInUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-0.5 block break-all text-sm font-medium text-blue-600 hover:text-blue-800"
                        >
                          {portal.tenantSignInUrl}
                        </a>
                      ) : (
                        <p className="mt-0.5 text-sm text-amber-700">
                          Set a tenant sign-in URL in Portal settings so invites become clickable links.
                        </p>
                      )}
                    </div>
                    <Link href="/properties/settings" className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}>
                      <Settings2 className="h-3.5 w-3.5" aria-hidden />
                      Portal settings
                    </Link>
                  </div>

                  {lastInvite ? (
                    <div className="rounded-[12px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
                      <p className="font-semibold">Invite for {lastInvite.tenantName}</p>
                      <p className="mt-1 text-xs text-amber-800">
                        Expires {new Date(lastInvite.expiresAt).toLocaleString()}. Copy now — shown once.
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <code className="max-w-full flex-1 break-all rounded-[10px] border border-amber-200 bg-white px-2 py-1.5 text-xs">
                          {lastInvite.inviteUrl || lastInvite.token}
                        </code>
                        <button
                          type="button"
                          className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                          onClick={() =>
                            void copyText(
                              lastInvite.inviteUrl ? "Invite link" : "Invite token",
                              lastInvite.inviteUrl || lastInvite.token,
                            )
                          }
                        >
                          Copy
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {composer === "tenant" ? (
                    <div className="rounded-[12px] border border-dashed border-slate-300 bg-slate-50/70 p-4">
                      <p className="text-sm font-semibold text-slate-900">New tenant</p>
                      <p className="mt-0.5 text-sm text-slate-500">
                        We’ll create their portal login and send an invite link.
                      </p>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        <label className="block">
                          {fieldLabel("Name")}
                          <input
                            className={WORKSPACE_INPUT_CLASS}
                            placeholder="Full name"
                            value={tenantForm.name}
                            onChange={(e) => setTenantForm((p) => ({ ...p, name: e.target.value }))}
                          />
                        </label>
                        <label className="block">
                          {fieldLabel("Email")}
                          <input
                            className={WORKSPACE_INPUT_CLASS}
                            type="email"
                            placeholder="tenant@email.com"
                            value={tenantForm.email}
                            onChange={(e) => setTenantForm((p) => ({ ...p, email: e.target.value }))}
                          />
                        </label>
                        <label className="block">
                          {fieldLabel("Phone (optional)")}
                          <input
                            className={WORKSPACE_INPUT_CLASS}
                            type="tel"
                            placeholder="(555) 555-5555"
                            value={tenantForm.phone}
                            onChange={(e) => setTenantForm((p) => ({ ...p, phone: e.target.value }))}
                          />
                        </label>
                      </div>
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                          disabled={busy === "tenant"}
                          onClick={() => void addTenant()}
                        >
                          {busy === "tenant" ? "Saving…" : "Save + invite"}
                        </button>
                        <button
                          type="button"
                          className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                          onClick={() => setComposer(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {tenants.length === 0 ? (
                    <WorkspaceEmptyState
                      icon={Users}
                      title="No tenants yet"
                      description="Add a tenant to create a portal invite, then attach them to a lease."
                      action={
                        <button
                          type="button"
                          className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                          onClick={() => openComposer("tenant")}
                        >
                          Add tenant
                        </button>
                      }
                    />
                  ) : (
                    <div className="grid gap-3 lg:grid-cols-[minmax(0,17.5rem)_minmax(0,1fr)]">
                      <ul
                        className={`grid gap-2 ${selectedTenant ? "max-lg:hidden" : ""}`}
                        role="listbox"
                        aria-label="Tenants"
                      >
                        {tenants.map((t) => {
                          const onThisBuilding = (t.leases || []).filter((l) =>
                            propertyLeaseIds.has(l.id),
                          );
                          const leaseHint =
                            onThisBuilding[0]?.unitName ||
                            t.leases?.[0]?.unitName ||
                            "Not on a lease yet";
                          const selected = selectedTenantId === t.id;
                          return (
                            <li key={t.id}>
                              <button
                                type="button"
                                role="option"
                                aria-selected={selected}
                                className={`flex w-full items-center gap-3 rounded-[12px] border bg-white px-3 py-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition ${
                                  selected
                                    ? "border-blue-300 ring-2 ring-blue-100"
                                    : "border-slate-200 hover:border-slate-300 hover:bg-slate-50/80"
                                }`}
                                onClick={() => openTenantDetail(t)}
                              >
                                <div
                                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold ring-1 ${
                                    t.accessStatus === "ready"
                                      ? "bg-emerald-50 text-emerald-700 ring-emerald-100"
                                      : t.accessStatus === "invite_pending"
                                        ? "bg-amber-50 text-amber-800 ring-amber-100"
                                        : "bg-slate-50 text-slate-500 ring-slate-200"
                                  }`}
                                  aria-hidden
                                >
                                  {initials(t.name)}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="truncate font-semibold text-slate-900">{t.name}</span>
                                    <span className={accessBadge(t.accessStatus)}>
                                      {accessLabel(t.accessStatus)}
                                    </span>
                                  </div>
                                  <p className="mt-0.5 truncate text-sm text-slate-500">{t.email}</p>
                                  {!selectedTenant ? (
                                    <p className="mt-0.5 truncate text-xs text-slate-400">{leaseHint}</p>
                                  ) : null}
                                </div>
                                <ChevronRight
                                  className="h-4 w-4 shrink-0 text-slate-300"
                                  aria-hidden
                                />
                              </button>
                            </li>
                          );
                        })}
                      </ul>

                      {selectedTenant ? (
                        <section className="overflow-hidden rounded-[12px] border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                          <div className="border-b border-slate-100 px-4 py-3">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="flex min-w-0 items-start gap-3">
                                <button
                                  type="button"
                                  className={`${WORKSPACE_HUB_BTN_GHOST_CLASS} lg:hidden`}
                                  onClick={closeTenantDetail}
                                >
                                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
                                  Back
                                </button>
                                <div
                                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-sm font-bold ring-1 ${
                                    selectedTenant.accessStatus === "ready"
                                      ? "bg-emerald-50 text-emerald-700 ring-emerald-100"
                                      : selectedTenant.accessStatus === "invite_pending"
                                        ? "bg-amber-50 text-amber-800 ring-amber-100"
                                        : "bg-slate-50 text-slate-500 ring-slate-200"
                                  }`}
                                  aria-hidden
                                >
                                  {initials(selectedTenant.name)}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <h3 className="text-lg font-semibold text-slate-900">
                                      {selectedTenant.name}
                                    </h3>
                                    <span className={accessBadge(selectedTenant.accessStatus)}>
                                      {accessLabel(selectedTenant.accessStatus)}
                                    </span>
                                    {selectedTenant.hasActiveSession ? (
                                      <span className={WORKSPACE_BADGE_INFO_CLASS}>Signed in</span>
                                    ) : null}
                                  </div>
                                  <p className="mt-0.5 text-sm text-slate-500">
                                    Added{" "}
                                    {selectedTenant.createdAt
                                      ? formatLeaseDate(selectedTenant.createdAt.slice(0, 10)) ||
                                        new Date(selectedTenant.createdAt).toLocaleDateString()
                                      : "—"}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                className={`${WORKSPACE_HUB_BTN_GHOST_CLASS} max-lg:hidden`}
                                onClick={closeTenantDetail}
                              >
                                Close
                              </button>
                            </div>
                          </div>

                          <div className="space-y-4 p-4">
                            <div className="grid gap-2 sm:grid-cols-2">
                              <div className="rounded-[10px] border border-slate-200/90 bg-slate-50/80 px-3 py-2.5">
                                <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                                  Email
                                </p>
                                <p className="mt-1 flex items-center gap-1.5 break-all text-sm font-medium text-slate-900">
                                  <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />
                                  {selectedTenant.email}
                                </p>
                              </div>
                              <div className="rounded-[10px] border border-slate-200/90 bg-slate-50/80 px-3 py-2.5">
                                <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                                  Phone
                                </p>
                                <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-slate-900">
                                  <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />
                                  {selectedTenant.phone?.trim() || "Not set"}
                                </p>
                              </div>
                            </div>

                            {editingTenantProfile ? (
                              <div className="rounded-[12px] border border-dashed border-slate-300 bg-slate-50/70 p-3">
                                <p className="text-sm font-semibold text-slate-900">Edit profile</p>
                                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                                  <label className="block">
                                    {fieldLabel("Name")}
                                    <input
                                      className={WORKSPACE_INPUT_CLASS}
                                      value={tenantEditForm.name}
                                      onChange={(e) =>
                                        setTenantEditForm((p) => ({ ...p, name: e.target.value }))
                                      }
                                    />
                                  </label>
                                  <label className="block">
                                    {fieldLabel("Phone")}
                                    <input
                                      className={WORKSPACE_INPUT_CLASS}
                                      type="tel"
                                      value={tenantEditForm.phone}
                                      onChange={(e) =>
                                        setTenantEditForm((p) => ({ ...p, phone: e.target.value }))
                                      }
                                    />
                                  </label>
                                </div>
                                <div className="mt-3 flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                                    disabled={busy === `tenant-${selectedTenant.id}-update`}
                                    onClick={() => void saveTenantProfile(selectedTenant.id)}
                                  >
                                    {busy === `tenant-${selectedTenant.id}-update`
                                      ? "Saving…"
                                      : "Save profile"}
                                  </button>
                                  <button
                                    type="button"
                                    className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                                    onClick={() => {
                                      setEditingTenantProfile(false);
                                      setTenantEditForm({
                                        name: selectedTenant.name,
                                        phone: selectedTenant.phone || "",
                                      });
                                    }}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : null}

                            <div>
                              <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                                Leases
                              </p>
                              {(selectedTenant.leases || []).length === 0 ? (
                                <p className="mt-1.5 text-sm text-slate-500">
                                  Not attached to a lease yet.{" "}
                                  <button
                                    type="button"
                                    className="font-medium text-blue-600 hover:text-blue-800"
                                    onClick={() => {
                                      setTab("leases");
                                      openComposer("lease");
                                      closeTenantDetail();
                                    }}
                                  >
                                    Add a lease
                                  </button>
                                </p>
                              ) : (
                                <ul className="mt-2 space-y-2">
                                  {(selectedTenant.leases || []).map((lease) => {
                                    const onBuilding = propertyLeaseIds.has(lease.id);
                                    return (
                                      <li
                                        key={lease.id}
                                        className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-slate-200 px-3 py-2.5"
                                      >
                                        <div className="min-w-0">
                                          <p className="text-sm font-semibold text-slate-900">
                                            {lease.unitName}
                                            {lease.isPrimary ? (
                                              <span className="ml-1.5 text-xs font-medium text-slate-400">
                                                Primary
                                              </span>
                                            ) : null}
                                          </p>
                                          <p className="text-xs text-slate-500">
                                            {LEASE_STATUSES.find((s) => s.value === lease.status)?.label ||
                                              lease.status}
                                            {onBuilding ? " · This building" : ""}
                                          </p>
                                        </div>
                                        {onBuilding ? (
                                          <button
                                            type="button"
                                            className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                                            onClick={() => {
                                              setTab("leases");
                                              closeTenantDetail();
                                            }}
                                          >
                                            View lease
                                          </button>
                                        ) : null}
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </div>

                            {selectedTenant.pendingInvite ? (
                              <div className="rounded-[10px] border border-amber-200 bg-amber-50/80 px-3 py-2.5 text-sm text-amber-950">
                                Invite pending · expires{" "}
                                {new Date(selectedTenant.pendingInvite.expiresAt).toLocaleString()}
                              </div>
                            ) : null}

                            <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                              {!editingTenantProfile ? (
                                <button
                                  type="button"
                                  className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                                  onClick={() => {
                                    setTenantEditForm({
                                      name: selectedTenant.name,
                                      phone: selectedTenant.phone || "",
                                    });
                                    setEditingTenantProfile(true);
                                  }}
                                >
                                  <Pencil className="h-3.5 w-3.5" aria-hidden />
                                  Edit profile
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className={
                                  selectedTenant.accessStatus === "ready"
                                    ? WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS
                                    : WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS
                                }
                                disabled={Boolean(busy?.startsWith(`tenant-${selectedTenant.id}`))}
                                onClick={() =>
                                  void tenantAction(
                                    selectedTenant,
                                    selectedTenant.accessStatus === "invite_pending" ||
                                      selectedTenant.accessStatus === "ready"
                                      ? "resend_invite"
                                      : "invite",
                                  )
                                }
                              >
                                {selectedTenant.accessStatus === "ready"
                                  ? "Reset invite"
                                  : selectedTenant.accessStatus === "invite_pending"
                                    ? "Resend invite"
                                    : "Send invite"}
                              </button>
                              {selectedTenant.accessStatus === "ready" ? (
                                <button
                                  type="button"
                                  className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                                  disabled={Boolean(busy?.startsWith(`tenant-${selectedTenant.id}`))}
                                  onClick={() => void tenantAction(selectedTenant, "revoke_sessions")}
                                >
                                  Sign out sessions
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className={WORKSPACE_HUB_BTN_DANGER_COMPACT_CLASS}
                                disabled={Boolean(busy?.startsWith(`tenant-${selectedTenant.id}`))}
                                onClick={() => void tenantAction(selectedTenant, "remove")}
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden />
                                Remove
                              </button>
                            </div>
                          </div>
                        </section>
                      ) : (
                        <div className="hidden items-center justify-center rounded-[12px] border border-dashed border-slate-200 bg-slate-50/50 px-6 py-16 text-center lg:flex">
                          <div>
                            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-white text-slate-400 ring-1 ring-slate-200">
                              <Users className="h-5 w-5" strokeWidth={1.5} aria-hidden />
                            </div>
                            <p className="mt-3 text-sm font-semibold text-slate-800">Select a tenant</p>
                            <p className="mt-1 max-w-xs text-sm text-slate-500">
                              Click someone in the list to see contact info, leases, and portal access.
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : null}

              {/* Leases */}
              {tab === "leases" ? (
                <div className="space-y-3">
                  {composer === "lease" ? (
                    <div className="rounded-[12px] border border-dashed border-slate-300 bg-slate-50/70 p-4">
                      <p className="text-sm font-semibold text-slate-900">New lease</p>
                      <p className="mt-0.5 text-sm text-slate-500">
                        Pick a unit and tenants. You can send the e-sign agreement right after create.
                      </p>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        <label className="block sm:col-span-2 lg:col-span-1">
                          {fieldLabel("Unit")}
                          <select
                            className={WORKSPACE_INPUT_CLASS}
                            value={leaseForm.unitId}
                            onChange={(e) => {
                              const unitId = e.target.value;
                              const unit = activeUnits.find((u) => u.id === unitId);
                              setLeaseForm((p) => ({
                                ...p,
                                unitId,
                                agreedRent: unit ? centsToDollarsInput(unit.askingRentCents) : p.agreedRent,
                              }));
                            }}
                          >
                            <option value="">Select unit</option>
                            {activeUnits.map((u) => {
                              const specs = unitSpecLine(u);
                              return (
                                <option key={u.id} value={u.id}>
                                  {u.name} · ask {formatPropertyMoney(u.askingRentCents)}
                                  {specs ? ` · ${specs}` : ""}
                                </option>
                              );
                            })}
                          </select>
                        </label>
                        <label className="block">
                          {fieldLabel("Agreed rent ($ / mo)")}
                          <input
                            className={WORKSPACE_INPUT_CLASS}
                            inputMode="decimal"
                            value={leaseForm.agreedRent}
                            onChange={(e) => setLeaseForm((p) => ({ ...p, agreedRent: e.target.value }))}
                          />
                        </label>
                        <label className="block">
                          {fieldLabel("Rent due day")}
                          <select
                            className={WORKSPACE_INPUT_CLASS}
                            value={leaseForm.dueDay}
                            onChange={(e) => setLeaseForm((p) => ({ ...p, dueDay: e.target.value }))}
                          >
                            {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                              <option key={d} value={String(d)}>
                                {dueDayLabel(d)} of each month
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block">
                          {fieldLabel("Start date")}
                          <input
                            className={WORKSPACE_INPUT_CLASS}
                            type="date"
                            value={leaseForm.startDate}
                            onChange={(e) => setLeaseForm((p) => ({ ...p, startDate: e.target.value }))}
                          />
                        </label>
                        <label className="block">
                          {fieldLabel("End date (optional)")}
                          <input
                            className={WORKSPACE_INPUT_CLASS}
                            type="date"
                            value={leaseForm.endDate}
                            onChange={(e) => setLeaseForm((p) => ({ ...p, endDate: e.target.value }))}
                          />
                        </label>
                        <label className="block">
                          {fieldLabel("Starting status")}
                          <select
                            className={WORKSPACE_INPUT_CLASS}
                            value={leaseForm.status}
                            onChange={(e) => setLeaseForm((p) => ({ ...p, status: e.target.value }))}
                          >
                            {LEASE_STATUSES.map((s) => (
                              <option key={s.value} value={s.value}>
                                {s.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <div className="sm:col-span-2 lg:col-span-3">
                          {fieldLabel("Tenants on this lease")}
                          {tenants.length === 0 ? (
                            <p className="mt-1 text-sm text-slate-500">
                              Add a tenant on the Tenants tab, then attach them here.
                            </p>
                          ) : (
                            <div className="mt-1.5 flex flex-wrap gap-2">
                              {tenants.map((t) => {
                                const on = leaseForm.tenantIds.includes(t.id);
                                return (
                                  <button
                                    key={t.id}
                                    type="button"
                                    className={
                                      on
                                        ? WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS
                                        : WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS
                                    }
                                    onClick={() => toggleLeaseTenant(t.id)}
                                  >
                                    {t.name}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="mt-4 flex flex-wrap gap-2">
                        <button
                          type="button"
                          className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                          disabled={busy === "lease"}
                          onClick={() => void addLease()}
                        >
                          {busy === "lease"
                            ? "Saving…"
                            : leaseForm.tenantIds.length
                              ? "Create lease + agreement"
                              : "Create lease"}
                        </button>
                        <button
                          type="button"
                          className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                          onClick={() => setComposer(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {activeLeases.length === 0 ? (
                    <WorkspaceEmptyState
                      icon={ScrollText}
                      title="No leases yet"
                      description="Create a lease on a unit, attach tenants, then send NXRENT’s built-in lease agreement for e-signature."
                      action={
                        <button
                          type="button"
                          className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                          onClick={() => openComposer("lease")}
                        >
                          Add lease
                        </button>
                      }
                    />
                  ) : (
                    <ul className="grid gap-3">
                      {activeLeases.map((l) => {
                        const tenantRows = l.tenants
                          .slice()
                          .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
                        const primary = tenantRows[0]?.tenant || null;
                        const names = tenantRows.map((t) => t.tenant.name).filter(Boolean);
                        const agreement = l.agreement || null;
                        const unit = activeUnits.find((u) => u.id === l.unitId) || null;
                        const specs = unit ? unitSpecLine(unit) : "";
                        const started = formatLeaseDate(l.startDate);
                        const ends = formatLeaseDate(l.endDate);
                        const borderTone =
                          l.status === "ACTIVE"
                            ? "border-emerald-200/80"
                            : l.status === "DRAFT"
                              ? "border-sky-200/80"
                              : l.status === "ENDED"
                                ? "border-amber-200/80"
                                : "border-slate-200";
                        return (
                          <li
                            key={l.id}
                            className={`overflow-hidden rounded-[12px] border bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${borderTone}`}
                          >
                            <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:justify-between sm:gap-5">
                              <div className="flex min-w-0 flex-1 items-start gap-3">
                                {primary ? (
                                  <div
                                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-50 text-sm font-bold text-blue-700 ring-1 ring-blue-100"
                                    aria-hidden
                                  >
                                    {initials(primary.name)}
                                  </div>
                                ) : (
                                  <div
                                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-50 text-slate-400 ring-1 ring-slate-200"
                                    aria-hidden
                                  >
                                    <ScrollText className="h-4 w-4" />
                                  </div>
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <h3 className="text-base font-semibold text-slate-900">{l.unitName}</h3>
                                    <span className={leaseStatusBadge(l.status)}>
                                      {LEASE_STATUSES.find((s) => s.value === l.status)?.label || l.status}
                                    </span>
                                    {agreement ? (
                                      <span className={agreementStatusBadge(agreement.status)}>
                                        {agreementLabel(agreement.status)}
                                      </span>
                                    ) : (
                                      <span className={WORKSPACE_BADGE_WARNING_CLASS}>Needs agreement</span>
                                    )}
                                  </div>
                                  {specs ? (
                                    <p className="mt-1 text-sm font-medium text-slate-700">{specs}</p>
                                  ) : null}
                                  <UnitAmenityChips value={unit?.whatsIncluded} className="mt-2" />
                                  <div className="mt-2">
                                    <p className="text-sm font-medium text-slate-900">
                                      {names.length ? names.join(", ") : "No tenants attached"}
                                    </p>
                                    {primary?.email ? (
                                      <p className="truncate text-sm text-slate-500">{primary.email}</p>
                                    ) : null}
                                  </div>

                                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                                    <div className="rounded-[10px] border border-slate-200/90 bg-slate-50/80 px-2.5 py-2">
                                      <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                                        Rent
                                      </p>
                                      <p className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">
                                        {formatPropertyMoney(l.agreedRentCents)}
                                        <span className="font-medium text-slate-500">/mo</span>
                                      </p>
                                    </div>
                                    <div className="rounded-[10px] border border-slate-200/90 bg-slate-50/80 px-2.5 py-2">
                                      <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                                        Due
                                      </p>
                                      <p className="mt-0.5 text-sm font-semibold text-slate-900">
                                        {dueDayLabel(l.dueDay)}
                                      </p>
                                    </div>
                                    <div className="rounded-[10px] border border-slate-200/90 bg-slate-50/80 px-2.5 py-2">
                                      <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                                        Started
                                      </p>
                                      <p className="mt-0.5 text-sm font-semibold text-slate-900">
                                        {started || "—"}
                                      </p>
                                    </div>
                                    <div className="rounded-[10px] border border-slate-200/90 bg-slate-50/80 px-2.5 py-2">
                                      <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                                        {ends ? "Ends" : "Balance"}
                                      </p>
                                      <p
                                        className={`mt-0.5 text-sm font-semibold tabular-nums ${
                                          ends
                                            ? "text-slate-900"
                                            : l.balanceCents > 0
                                              ? "text-rose-700"
                                              : "text-slate-900"
                                        }`}
                                      >
                                        {ends ? ends : formatPropertyMoney(l.balanceCents)}
                                      </p>
                                    </div>
                                  </div>
                                  {ends ? (
                                    <p className="mt-2">
                                      <span className={balanceBadge(l.balanceCents)}>
                                        Balance {formatPropertyMoney(l.balanceCents)}
                                      </span>
                                    </p>
                                  ) : null}
                                </div>
                              </div>

                              <div className="flex shrink-0 flex-col gap-2 sm:w-[11.5rem] sm:items-stretch">
                                {agreement ? (
                                  <Link
                                    href={`/agreements/${agreement.id}`}
                                    className={`${WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS} justify-center`}
                                  >
                                    <FileSignature className="h-3.5 w-3.5" aria-hidden />
                                    Open agreement
                                  </Link>
                                ) : (
                                  <Link
                                    href={`/agreements/new?propertyLeaseId=${encodeURIComponent(l.id)}`}
                                    className={`${
                                      names.length
                                        ? WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS
                                        : WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS
                                    } justify-center`}
                                  >
                                    <FileSignature className="h-3.5 w-3.5" aria-hidden />
                                    Create agreement
                                  </Link>
                                )}
                                <label className="block">
                                  <span className="sr-only">Lease status</span>
                                  <select
                                    className={WORKSPACE_INPUT_CLASS}
                                    value={l.status}
                                    disabled={busy === `lease-${l.id}`}
                                    onChange={(e) => void setLeaseStatus(l.id, e.target.value)}
                                    aria-label={`Status for ${l.unitName} lease`}
                                  >
                                    {LEASE_STATUSES.map((s) => (
                                      <option key={s.value} value={s.value}>
                                        {s.label}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <div className="flex flex-wrap gap-2 sm:flex-col sm:items-stretch">
                                  <button
                                    type="button"
                                    className={`${WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS} justify-center`}
                                    onClick={() => {
                                      setTab("money");
                                      setLedgerForm((p) => ({ ...p, leaseId: l.id }));
                                      openComposer("ledger");
                                    }}
                                  >
                                    <Receipt className="h-3.5 w-3.5" aria-hidden />
                                    Ledger
                                  </button>
                                  <button
                                    type="button"
                                    className={`${WORKSPACE_HUB_BTN_DANGER_COMPACT_CLASS} justify-center`}
                                    disabled={busy === `lease-${l.id}`}
                                    onClick={() => void removeLease(l)}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                                    Remove
                                  </button>
                                </div>
                              </div>
                            </div>
                            {!agreement && names.length > 0 ? (
                              <div className="border-t border-amber-100 bg-amber-50/70 px-4 py-2.5 text-sm text-amber-950">
                                No signed agreement yet — create one to send for e-signature.
                              </div>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ) : null}

              {/* Tickets */}
              {tab === "tickets" ? (
                <div className="space-y-3">
                  <div className="rounded-[12px] border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-sm text-slate-600">
                    Tenants submit tickets (with photos) from{" "}
                    <span className="font-medium text-slate-800">p.nxrent.com</span>. You get an in-app
                    and email notice when a new one arrives. You can also log a call-in request yourself.
                  </div>

                  {composer === "ticket" ? (
                    <div className="rounded-[12px] border border-dashed border-slate-300 bg-slate-50/70 p-3">
                      <p className="text-sm font-semibold text-slate-900">Log ticket</p>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <label className="block">
                          {fieldLabel("Lease / unit")}
                          <select
                            className={WORKSPACE_INPUT_CLASS}
                            value={ticketForm.leaseId}
                            onChange={(e) => {
                              const leaseId = e.target.value;
                              const lease = activeLeases.find((l) => l.id === leaseId);
                              const firstTenant = lease?.tenants[0]?.tenant.id || "";
                              setTicketForm((p) => ({
                                ...p,
                                leaseId,
                                tenantId: firstTenant,
                              }));
                            }}
                          >
                            <option value="">Select lease</option>
                            {activeLeases.map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.unitName} · {l.tenants.map((t) => t.tenant.name).join(", ") || "no tenants"}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block">
                          {fieldLabel("Tenant")}
                          <select
                            className={WORKSPACE_INPUT_CLASS}
                            value={ticketForm.tenantId}
                            onChange={(e) => setTicketForm((p) => ({ ...p, tenantId: e.target.value }))}
                            disabled={!ticketForm.leaseId}
                          >
                            <option value="">Select tenant</option>
                            {ticketLeaseTenants.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block">
                          {fieldLabel("Category")}
                          <select
                            className={WORKSPACE_INPUT_CLASS}
                            value={ticketForm.category}
                            onChange={(e) => setTicketForm((p) => ({ ...p, category: e.target.value }))}
                          >
                            {PROPERTY_TICKET_CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {propertyTicketCategoryLabel(c)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block">
                          {fieldLabel("Priority")}
                          <select
                            className={WORKSPACE_INPUT_CLASS}
                            value={ticketForm.priority}
                            onChange={(e) => setTicketForm((p) => ({ ...p, priority: e.target.value }))}
                          >
                            {PROPERTY_TICKET_PRIORITIES.map((p) => (
                              <option key={p} value={p}>
                                {propertyTicketPriorityLabel(p)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block sm:col-span-2">
                          {fieldLabel("Subject")}
                          <input
                            className={WORKSPACE_INPUT_CLASS}
                            value={ticketForm.subject}
                            onChange={(e) => setTicketForm((p) => ({ ...p, subject: e.target.value }))}
                            placeholder="e.g. Leaking kitchen faucet"
                          />
                        </label>
                        <label className="block sm:col-span-2">
                          {fieldLabel("Details")}
                          <textarea
                            className={`${WORKSPACE_INPUT_CLASS} min-h-[96px] py-2`}
                            value={ticketForm.body}
                            onChange={(e) => setTicketForm((p) => ({ ...p, body: e.target.value }))}
                            placeholder="What needs attention?"
                          />
                        </label>
                      </div>
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                          disabled={busy === "ticket"}
                          onClick={() => void createTicket()}
                        >
                          {busy === "ticket" ? "Saving…" : "Save ticket"}
                        </button>
                        <button
                          type="button"
                          className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                          onClick={() => setComposer(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {tickets.length === 0 ? (
                    <WorkspaceEmptyState
                      icon={LifeBuoy}
                      title="No tickets yet"
                      description="When tenants submit a request from the portal, it lands here. Log a ticket yourself for phone or walk-in reports."
                      action={
                        <button
                          type="button"
                          className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                          onClick={() => openComposer("ticket")}
                        >
                          Log ticket
                        </button>
                      }
                    />
                  ) : (
                    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
                      <ul className="divide-y divide-slate-100 overflow-hidden rounded-[12px] border border-slate-200">
                        {tickets.map((t) => {
                          const active = selectedTicketId === t.id;
                          return (
                            <li key={t.id}>
                              <button
                                type="button"
                                className={`w-full px-4 py-3 text-left transition ${
                                  active ? "bg-blue-50/70" : "bg-white hover:bg-slate-50"
                                }`}
                                onClick={() => void openTicketDetail(t.id)}
                              >
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-semibold text-slate-900">{t.subject}</span>
                                  <span className={ticketStatusBadge(t.status)}>
                                    {t.statusLabel || propertyTicketStatusLabel(t.status)}
                                  </span>
                                  <span className={ticketPriorityBadge(t.priority)}>
                                    {t.priorityLabel || propertyTicketPriorityLabel(t.priority)}
                                  </span>
                                </div>
                                <p className="mt-1 text-sm text-slate-600">
                                  {t.tenantName || "Tenant"}
                                  {t.unitName ? ` · ${t.unitName}` : ""}
                                  {` · ${t.categoryLabel || propertyTicketCategoryLabel(t.category)}`}
                                </p>
                                <p className="mt-0.5 text-xs text-slate-400">
                                  {new Date(t.createdAt).toLocaleString()}
                                  {t.replyCount ? ` · ${t.replyCount} replies` : ""}
                                  {t.photoCount ? ` · ${t.photoCount} photos` : ""}
                                </p>
                              </button>
                            </li>
                          );
                        })}
                      </ul>

                      <div className="rounded-[12px] border border-slate-200 bg-white p-4">
                        {!selectedTicket ? (
                          <div className="flex h-full min-h-[180px] items-center justify-center text-sm text-slate-500">
                            Select a ticket to read the thread and reply.
                          </div>
                        ) : (
                          <div className="space-y-4">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="min-w-0">
                                <h3 className="text-base font-semibold text-slate-900">
                                  {selectedTicket.subject}
                                </h3>
                                <p className="mt-1 text-sm text-slate-600">
                                  {selectedTicket.tenantName}
                                  {selectedTicket.tenantEmail ? ` · ${selectedTicket.tenantEmail}` : ""}
                                  {selectedTicket.unitName ? ` · ${selectedTicket.unitName}` : ""}
                                </p>
                              </div>
                              <select
                                className={`${WORKSPACE_INPUT_CLASS} !h-9 w-[9rem]`}
                                value={selectedTicket.status}
                                disabled={busy === `ticket-${selectedTicket.id}`}
                                onChange={(e) => void updateTicketStatus(selectedTicket.id, e.target.value)}
                              >
                                {PROPERTY_TICKET_STATUSES.map((s) => (
                                  <option key={s} value={s}>
                                    {propertyTicketStatusLabel(s)}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="rounded-[10px] border border-slate-100 bg-slate-50/80 px-3 py-3 text-sm text-slate-700 whitespace-pre-wrap">
                              {selectedTicket.body}
                            </div>

                            {(selectedTicket.attachments || []).length > 0 ? (
                              <div className="space-y-2">
                                <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                                  Photos
                                </p>
                                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                                  {(selectedTicket.attachments || []).map((a) => (
                                    <a
                                      key={a.id}
                                      href={a.url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="overflow-hidden rounded-[10px] border border-slate-200 bg-slate-50"
                                    >
                                      {/* eslint-disable-next-line @next/next/no-img-element */}
                                      <img
                                        src={a.url}
                                        alt={a.fileName}
                                        className="h-28 w-full object-cover"
                                      />
                                    </a>
                                  ))}
                                </div>
                              </div>
                            ) : null}

                            <div className="space-y-2">
                              <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                                Thread
                              </p>
                              {(selectedTicket.replies || []).length === 0 ? (
                                <p className="text-sm text-slate-500">No replies yet.</p>
                              ) : (
                                <ul className="space-y-2">
                                  {(selectedTicket.replies || []).map((r) => (
                                    <li
                                      key={r.id}
                                      className={`rounded-[10px] border px-3 py-2 text-sm ${
                                        r.authorKind === "OWNER"
                                          ? "border-blue-100 bg-blue-50/60 text-slate-800"
                                          : "border-slate-200 bg-white text-slate-700"
                                      }`}
                                    >
                                      <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                                        {r.authorKind === "OWNER" ? "You" : "Tenant"} ·{" "}
                                        {new Date(r.createdAt).toLocaleString()}
                                      </p>
                                      <p className="mt-1 whitespace-pre-wrap">{r.body}</p>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>

                            {selectedTicket.status !== "CLOSED" ? (
                              <div className="space-y-2 border-t border-slate-100 pt-3">
                                <label className="block">
                                  {fieldLabel("Reply to tenant")}
                                  <textarea
                                    className={`${WORKSPACE_INPUT_CLASS} min-h-[88px] py-2`}
                                    value={ticketReply}
                                    onChange={(e) => setTicketReply(e.target.value)}
                                    placeholder="Update the tenant on progress…"
                                  />
                                </label>
                                <div className="flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                                    disabled={busy === `ticket-reply-${selectedTicket.id}`}
                                    onClick={() => void replyToTicket()}
                                  >
                                    {busy === `ticket-reply-${selectedTicket.id}`
                                      ? "Sending…"
                                      : "Send reply"}
                                  </button>
                                  {selectedTicket.status !== "RESOLVED" ? (
                                    <button
                                      type="button"
                                      className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                                      disabled={busy === `ticket-${selectedTicket.id}`}
                                      onClick={() =>
                                        void updateTicketStatus(selectedTicket.id, "RESOLVED")
                                      }
                                    >
                                      Mark resolved
                                    </button>
                                  ) : null}
                                </div>
                              </div>
                            ) : null}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ) : null}

              {/* Money: fees, ledger, notices */}
              {tab === "money" ? (
                <div className="space-y-6">
                  <div>
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400">
                          Applications
                        </p>
                        <h3 className="text-sm font-semibold text-slate-900">Application fees</h3>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                          onClick={() => openComposer("ledger")}
                        >
                          <FileText className="h-3.5 w-3.5" aria-hidden />
                          Ledger entry
                        </button>
                        <button
                          type="button"
                          className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                          onClick={() => openComposer("notice")}
                        >
                          Notice
                        </button>
                        <button
                          type="button"
                          className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                          onClick={() => openComposer("fee")}
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden />
                          Request fee
                        </button>
                      </div>
                    </div>

                    {composer === "fee" ? (
                      <div className="mb-3 rounded-[12px] border border-dashed border-slate-300 bg-slate-50/70 p-3">
                        <p className="text-sm font-semibold text-slate-900">Request application fee</p>
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          <label className="block">
                            {fieldLabel("Applicant name")}
                            <input
                              className={WORKSPACE_INPUT_CLASS}
                              value={feeForm.applicantName}
                              onChange={(e) => setFeeForm((p) => ({ ...p, applicantName: e.target.value }))}
                            />
                          </label>
                          <label className="block">
                            {fieldLabel("Applicant email")}
                            <input
                              className={WORKSPACE_INPUT_CLASS}
                              type="email"
                              value={feeForm.applicantEmail}
                              onChange={(e) => setFeeForm((p) => ({ ...p, applicantEmail: e.target.value }))}
                            />
                          </label>
                          <label className="block">
                            {fieldLabel("Amount ($)")}
                            <input
                              className={WORKSPACE_INPUT_CLASS}
                              inputMode="decimal"
                              value={feeForm.amount}
                              onChange={(e) => setFeeForm((p) => ({ ...p, amount: e.target.value }))}
                            />
                          </label>
                          <label className="block">
                            {fieldLabel("Unit (optional)")}
                            <select
                              className={WORKSPACE_INPUT_CLASS}
                              value={feeForm.unitId}
                              onChange={(e) => setFeeForm((p) => ({ ...p, unitId: e.target.value }))}
                            >
                              <option value="">Whole property</option>
                              {activeUnits.map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                        <div className="mt-3 flex gap-2">
                          <button
                            type="button"
                            className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                            disabled={busy === "fee"}
                            onClick={() => void requestFee()}
                          >
                            {busy === "fee" ? "Saving…" : "Create request"}
                          </button>
                          <button
                            type="button"
                            className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                            onClick={() => setComposer(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {composer === "ledger" ? (
                      <div className="mb-3 rounded-[12px] border border-dashed border-slate-300 bg-slate-50/70 p-3">
                        <p className="text-sm font-semibold text-slate-900">Ledger entry</p>
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          <label className="block sm:col-span-2">
                            {fieldLabel("Lease")}
                            <select
                              className={WORKSPACE_INPUT_CLASS}
                              value={ledgerForm.leaseId}
                              onChange={(e) => setLedgerForm((p) => ({ ...p, leaseId: e.target.value }))}
                            >
                              <option value="">Select lease</option>
                              {activeLeases.map((l) => (
                                <option key={l.id} value={l.id}>
                                  {l.unitName} · bal {formatPropertyMoney(l.balanceCents)}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="block">
                            {fieldLabel("Type")}
                            <select
                              className={WORKSPACE_INPUT_CLASS}
                              value={ledgerForm.type}
                              onChange={(e) => setLedgerForm((p) => ({ ...p, type: e.target.value }))}
                            >
                              {LEDGER_TYPES.map((t) => (
                                <option key={t.value} value={t.value}>
                                  {t.label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="block">
                            {fieldLabel("Amount ($)")}
                            <input
                              className={WORKSPACE_INPUT_CLASS}
                              inputMode="decimal"
                              value={ledgerForm.amount}
                              onChange={(e) => setLedgerForm((p) => ({ ...p, amount: e.target.value }))}
                            />
                          </label>
                          <label className="block sm:col-span-2">
                            {fieldLabel("Description")}
                            <input
                              className={WORKSPACE_INPUT_CLASS}
                              value={ledgerForm.description}
                              onChange={(e) =>
                                setLedgerForm((p) => ({ ...p, description: e.target.value }))
                              }
                            />
                          </label>
                        </div>
                        <div className="mt-3 flex gap-2">
                          <button
                            type="button"
                            className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                            disabled={busy === "ledger"}
                            onClick={() => void addLedger()}
                          >
                            {busy === "ledger" ? "Saving…" : "Add entry"}
                          </button>
                          <button
                            type="button"
                            className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                            onClick={() => setComposer(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {composer === "notice" ? (
                      <div className="mb-3 rounded-[12px] border border-dashed border-slate-300 bg-slate-50/70 p-3">
                        <p className="text-sm font-semibold text-slate-900">Publish notice</p>
                        <div className="mt-3 grid gap-3">
                          <label className="block">
                            {fieldLabel("Lease")}
                            <select
                              className={WORKSPACE_INPUT_CLASS}
                              value={noticeForm.leaseId}
                              onChange={(e) => setNoticeForm((p) => ({ ...p, leaseId: e.target.value }))}
                            >
                              <option value="">Select lease</option>
                              {activeLeases.map((l) => (
                                <option key={l.id} value={l.id}>
                                  {l.unitName}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="block">
                            {fieldLabel("Title")}
                            <input
                              className={WORKSPACE_INPUT_CLASS}
                              value={noticeForm.title}
                              onChange={(e) => setNoticeForm((p) => ({ ...p, title: e.target.value }))}
                            />
                          </label>
                          <label className="block">
                            {fieldLabel("Body")}
                            <textarea
                              className={WORKSPACE_INPUT_CLASS}
                              rows={4}
                              value={noticeForm.body}
                              onChange={(e) => setNoticeForm((p) => ({ ...p, body: e.target.value }))}
                            />
                          </label>
                        </div>
                        <div className="mt-3 flex gap-2">
                          <button
                            type="button"
                            className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                            disabled={busy === "notice"}
                            onClick={() => void publishNotice()}
                          >
                            {busy === "notice" ? "Publishing…" : "Publish"}
                          </button>
                          <button
                            type="button"
                            className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                            onClick={() => setComposer(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {fees.length === 0 ? (
                      <WorkspaceEmptyState
                        icon={Receipt}
                        title="No application fees"
                        description="Request a fee when an applicant wants a unit. Mark paid when you receive payment."
                      />
                    ) : (
                      <ul className="divide-y divide-slate-100 overflow-hidden rounded-[12px] border border-slate-200">
                        {fees.map((f) => (
                          <li
                            key={f.id}
                            className="flex flex-wrap items-center justify-between gap-3 bg-white px-4 py-3 text-sm"
                          >
                            <div>
                              <div className="font-semibold text-slate-900">
                                {f.applicantName} · {formatPropertyMoney(f.amountCents)}
                              </div>
                              <div className="text-xs text-slate-500">
                                {f.applicantEmail}
                                {f.unitName ? ` · ${f.unitName}` : ""}
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={feeBadge(f.status)}>{f.status}</span>
                              {f.status === "REQUESTED" || f.status === "DRAFT" ? (
                                <>
                                  <button
                                    type="button"
                                    className={WORKSPACE_HUB_BTN_PRIMARY_COMPACT_CLASS}
                                    disabled={busy === `fee-${f.id}`}
                                    onClick={() => void updateFee(f.id, "mark_paid")}
                                  >
                                    Mark paid
                                  </button>
                                  <button
                                    type="button"
                                    className={WORKSPACE_HUB_BTN_SECONDARY_COMPACT_CLASS}
                                    disabled={busy === `fee-${f.id}`}
                                    onClick={() => void updateFee(f.id, "waive")}
                                  >
                                    Waive
                                  </button>
                                </>
                              ) : null}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
