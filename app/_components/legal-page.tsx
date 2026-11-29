import Link from "next/link";
import type { ReactNode } from "react";
import { PublicShell } from "@/app/_components/public-shell";
import { NXRENT_BRAND_NAME, NXRENT_TAGLINE } from "@/lib/brand";

const LEGAL_LAST_UPDATED = "October 12, 2026";

const LEGAL_NAV = [
  { href: "/terms", label: "Terms of Service" },
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/legal/nxrent-payments", label: "Online payments" },
  { href: "/legal/sms-opt-in", label: "SMS consent" },
] as const;

type LegalNavHref = (typeof LEGAL_NAV)[number]["href"];

const linkClass =
  "font-medium text-slate-900 underline decoration-slate-300 underline-offset-[3px] transition hover:decoration-slate-900";

export function LegalLink({ href, children }: { href: string; children: ReactNode }) {
  if (href.startsWith("/")) {
    return (
      <Link href={href} className={linkClass}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} className={linkClass}>
      {children}
    </a>
  );
}

export function LegalDocumentPage({
  activeHref,
  title,
  description,
  children,
}: {
  activeHref: LegalNavHref;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const shellHref =
    activeHref === "/privacy"
      ? "/privacy"
      : activeHref === "/terms"
        ? "/terms"
        : activeHref;

  return (
    <PublicShell activeHref={shellHref}>
      <section className="border-b border-slate-200 bg-[#fafafa]">
        <div className="nx-public-shell nx-public-shell--narrow py-12 sm:py-16">
          <header className="mb-8 rounded-2xl border border-slate-200 bg-white p-6 sm:mb-10 sm:p-8">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
              {NXRENT_BRAND_NAME} · Legal
            </p>
            <h1 className="mt-3 text-[clamp(1.85rem,3.6vw,2.75rem)] font-semibold leading-[1.12] tracking-[-0.035em] text-slate-900">
              {title}
            </h1>
            {description ? (
              <p className="mt-3 max-w-2xl text-[15px] leading-7 text-slate-600">{description}</p>
            ) : null}
            <p className="mt-2 text-[13px] text-slate-500">
              Last updated {LEGAL_LAST_UPDATED} · {NXRENT_TAGLINE}
            </p>

            <nav
              aria-label="Legal documents"
              className="mt-6 flex flex-wrap gap-x-1 border-b border-slate-200"
            >
              {LEGAL_NAV.map((item) => {
                const current = activeHref === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={current ? "page" : undefined}
                    className={`-mb-px border-b-2 px-3 py-2.5 text-[13px] font-semibold transition ${
                      current
                        ? "border-slate-900 text-slate-900"
                        : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </header>

          <article className="rounded-2xl border border-slate-200 bg-white px-5 py-2 sm:px-8">
            {children}
          </article>
        </div>
      </section>
    </PublicShell>
  );
}

export function LegalSection({
  title,
  children,
  last = false,
  id: idProp,
}: {
  title: string;
  children: ReactNode;
  last?: boolean;
  /** Stable anchor override (e.g. billing-cancellation for checkout deep links). */
  id?: string;
}) {
  const id =
    idProp?.trim() ||
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

  return (
    <section
      id={id}
      className={`scroll-mt-28 py-7 sm:py-8 ${last ? "pb-8 sm:pb-10" : "border-b border-slate-100"}`}
    >
      <h2 className="mb-3 text-[15px] font-semibold tracking-tight text-slate-900 sm:text-base">
        <a href={`#${id}`} className="transition hover:text-slate-700">
          {title}
        </a>
      </h2>
      <div className="space-y-3.5 text-[15px] leading-relaxed text-slate-600">{children}</div>
    </section>
  );
}

export function LegalParagraph({ children }: { children: ReactNode }) {
  return <p>{children}</p>;
}

export function LegalList({ items }: { items: ReactNode[] }) {
  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((item, i) => (
        <li key={i} className="flex gap-3">
          <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-900" aria-hidden />
          <span className="min-w-0">{item}</span>
        </li>
      ))}
    </ul>
  );
}

export function LegalSubheading({
  id,
  children,
}: {
  id?: string;
  children: ReactNode;
}) {
  return (
    <p id={id} className="scroll-mt-24 pt-1 text-[13px] font-semibold text-slate-800">
      {children}
    </p>
  );
}
