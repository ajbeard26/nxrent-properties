"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, MapPin } from "lucide-react";

type OwnerLocationOption = {
  id: string;
  name: string;
};

const STORAGE_KEY = "nxrent.owner.activeLocationId";

function readStoredOwnerLocationId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)?.trim();
    return raw || null;
  } catch {
    return null;
  }
}

function writeStoredOwnerLocationId(locationId: string) {
  try {
    window.localStorage.setItem(STORAGE_KEY, locationId);
    window.dispatchEvent(
      new CustomEvent("nxrent:active-location", { detail: { locationId } }),
    );
  } catch {
    // ignore
  }
}

type Props = {
  salonName: string;
  locations: OwnerLocationOption[];
};

/** Header location switcher — shown only when the workspace has 2+ locations. */
export function OwnerLocationSwitcher({ salonName, locations }: Props) {
  const router = useRouter();
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);

  const sorted = useMemo(
    () => [...locations].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })),
    [locations],
  );

  useEffect(() => {
    if (sorted.length < 2) return;
    const stored = readStoredOwnerLocationId();
    const next =
      (stored && sorted.some((l) => l.id === stored) ? stored : null) || sorted[0]?.id || null;
    setActiveId(next);
    if (next && next !== stored) writeStoredOwnerLocationId(next);
  }, [sorted]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (sorted.length < 2) return null;

  const active = sorted.find((l) => l.id === activeId) ?? sorted[0]!;
  const workspaceLabel = salonName.trim() || "Workspace";

  function selectLocation(location: OwnerLocationOption) {
    setActiveId(location.id);
    writeStoredOwnerLocationId(location.id);
    setOpen(false);
    router.push(`/locations?open=${encodeURIComponent(location.id)}`);
  }

  return (
    <div className="owner-location-switcher" ref={rootRef}>
      <button
        type="button"
        className="owner-location-switcher__trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={menuId}
        title="Switch location"
        onClick={() => setOpen((v) => !v)}
      >
        <MapPin className="owner-location-switcher__pin" strokeWidth={1.9} aria-hidden />
        <span className="owner-location-switcher__copy">
          <span className="owner-location-switcher__salon">{workspaceLabel}</span>
          <span className="owner-location-switcher__location">{active.name}</span>
        </span>
        <ChevronDown
          className={`owner-location-switcher__chevron${open ? " is-open" : ""}`}
          strokeWidth={2}
          aria-hidden
        />
      </button>

      {open ? (
        <div className="owner-location-switcher__menu" id={menuId} role="listbox" aria-label="Locations">
          <p className="owner-location-switcher__menu-label">Locations</p>
          {sorted.map((location) => {
            const selected = location.id === active.id;
            return (
              <button
                key={location.id}
                type="button"
                role="option"
                aria-selected={selected}
                className={`owner-location-switcher__option${selected ? " is-selected" : ""}`}
                onClick={() => selectLocation(location)}
              >
                <MapPin className="h-3.5 w-3.5 shrink-0 opacity-70" strokeWidth={1.9} aria-hidden />
                <span className="min-w-0 truncate">{location.name}</span>
              </button>
            );
          })}
          <Link
            href="/locations"
            className="owner-location-switcher__manage"
            onClick={() => setOpen(false)}
          >
            Manage locations
          </Link>
        </div>
      ) : null}
    </div>
  );
}
