"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type AddressSuggestion = {
  label: string;
  address: string;
  city: string;
  state: string;
  zipCode: string;
  latitude: number;
  longitude: number;
};

type Props = {
  disabled?: boolean;
  /** Workspace market country — biases Nominatim to US or CA. */
  country?: "US" | "CA";
  /** Called when user picks a suggestion */
  onResolved: (s: AddressSuggestion) => void;
  /** Called when user clears selection or switches to manual */
  onClear: () => void;
  /** Short line shown when address is locked in from lookup */
  resolvedSummary: string | null;
  inputClassName?: string;
};

export function AddressLookup({
  disabled,
  country,
  onResolved,
  onClear,
  resolvedSummary,
  inputClassName = "w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200",
}: Props) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchSuggestions = useCallback(async (q: string) => {
    if (q.trim().length < 3) {
      setSuggestions([]);
      return;
    }
    setLoading(true);
    try {
      const params = new URLSearchParams({ q: q.trim() });
      if (country === "CA" || country === "US") params.set("country", country);
      const res = await fetch(`/api/address/suggest?${params}`, {
        cache: "no-store",
      });
      const data = await res.json();
      setSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
    } catch {
      setSuggestions([]);
    } finally {
      setLoading(false);
    }
  }, [country]);

  useEffect(() => {
    if (resolvedSummary) {
      setQuery("");
      setOpen(false);
      setSuggestions([]);
    }
  }, [resolvedSummary]);

  useEffect(() => {
    if (resolvedSummary || disabled) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      void fetchSuggestions(query);
    }, 450);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query, fetchSuggestions, resolvedSummary, disabled]);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  if (resolvedSummary) {
    return (
      <div className="address-lookup-resolved">
        <div className="address-lookup-verified-row">
          <span className="address-lookup-verified-badge">Verified</span>
          <span className="address-lookup-verified-text">{resolvedSummary}</span>
        </div>
        <button
          type="button"
          className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-50"
          disabled={disabled}
          onClick={() => {
            onClear();
            setQuery("");
            setSuggestions([]);
            setOpen(false);
          }}
        >
          Change address
        </button>
      </div>
    );
  }

  return (
    <div className="address-lookup-wrap" ref={wrapRef}>
      <input
        type="text"
        role="combobox"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        disabled={disabled}
        className={inputClassName}
        placeholder="Start typing street and city…"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls="address-suggest-list"
      />
      {loading ? <div className="address-lookup-hint">Searching…</div> : null}
      {open && suggestions.length > 0 ? (
        <ul id="address-suggest-list" className="address-lookup-list" role="listbox">
          {suggestions.map((s) => (
            <li key={`${s.label}-${s.latitude}-${s.longitude}`}>
              <button
                type="button"
                className="address-lookup-item"
                onClick={() => {
                  onResolved(s);
                  setOpen(false);
                  setSuggestions([]);
                  setQuery("");
                }}
              >
                {s.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {open && !loading && query.trim().length >= 3 && suggestions.length === 0 ? (
        <div className="address-lookup-hint">No matches — try another spelling or add more detail.</div>
      ) : null}
    </div>
  );
}
