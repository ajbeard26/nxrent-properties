import { locationTelHref } from "@/lib/location-display";

type Props = {
  phone: string | null | undefined;
  className?: string;
};

/** Click-to-call link for public salon / waitlist location blocks. */
export function PublicLocationPhone({ phone, className = "" }: Props) {
  const label = phone?.trim();
  if (!label) return null;
  const href = locationTelHref(label);
  const base = className || "text-[13px] font-semibold text-blue-700 transition hover:text-blue-900";
  if (!href) {
    return <p className={className || "text-[13px] text-slate-500"}>{label}</p>;
  }
  return (
    <a href={href} className={`inline-flex items-center gap-1.5 ${base}`}>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z" />
      </svg>
      {label}
    </a>
  );
}
