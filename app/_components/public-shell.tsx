"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useEffect } from "react";
import { GooglePlayStoreBadge } from "@/app/_components/google-play-store-badge";
import { PublicBrandLogo } from "@/app/_components/public-brand-logo";
import { isLegacyNativeWebShellHint } from "@/lib/capacitor-native";
import { NXRENT_TAGLINE } from "@/lib/brand";
import {
  appHref,
  bookDemoHref,
  demoStartHref,
  isDemoDeployment,
  marketplaceHref,
  sandboxStartHref,
  trialStartHref,
} from "@/lib/site-urls";

type PublicNavItem = {
  href: string;
  label: string;
};

function NavHref({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
}) {
  return href.startsWith("/") ? (
    <Link href={href} className={className}>
      {children}
    </Link>
  ) : (
    <a href={href} className={className}>
      {children}
    </a>
  );
}

export function PublicShell({
  activeHref,
  homeChrome = false,
  brandHref,
  navItems,
  children,
}: {
  activeHref: string;
  homeChrome?: boolean;
  /** Override logo destination when needed. */
  brandHref?: string;
  /** Override primary marketing nav when needed. */
  navItems?: PublicNavItem[];
  children: React.ReactNode;
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileMenuPath, setMobileMenuPath] = useState<string | null>(null);
  const pathname = usePathname();
  const currentPath = pathname || "/";
  const isCapacitorApp = isLegacyNativeWebShellHint();
  const effectiveMobileMenuOpen = mobileMenuOpen && mobileMenuPath === currentPath;
  const demoDeployment = isDemoDeployment();
  /** Public auth / finish-signup flows: show Home instead of Log in / Start free. */
  const isVerifyEmailRoute = activeHref === "/verify-email";
  const isAuthRoute =
    activeHref === "/login" ||
    activeHref === "/register" ||
    activeHref === "/onboarding/google" ||
    isVerifyEmailRoute;
  /** Verify-email: no Home CTA — stay on the code screen only. */
  const showAuthHomeCta = isAuthRoute && !isVerifyEmailRoute;
  /** Native shell: only login vs register needs the bottom tab switcher. */
  const isCapacitorLoginRegisterTabs = activeHref === "/login" || activeHref === "/register";
  const homeHref = brandHref ?? marketplaceHref("/");
  const nav: PublicNavItem[] = navItems ?? [
    { href: marketplaceHref("/features"), label: "Features" },
    { href: marketplaceHref("/industries"), label: "Industries" },
    ...(demoDeployment ? [] : [{ href: marketplaceHref("/pricing"), label: "Pricing" }]),
  ];

  const activeLabel =
    activeHref === "/features"
      ? "features"
      : activeHref === "/industries"
        ? "industries"
      : activeHref === "/pricing"
        ? "pricing"
        : activeHref.replace("/", "");

  const activeNavIndex = nav.findIndex((item) => item.label.toLowerCase() === activeLabel);
  const [headerScrolled, setHeaderScrolled] = useState(false);

  useEffect(() => {
    if (!homeChrome) return;
    const onScroll = () => setHeaderScrolled(window.scrollY > 64);
    const frame = window.requestAnimationFrame(onScroll);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
    };
  }, [homeChrome]);
  const headerSolid = homeChrome && headerScrolled;

  const rootClass = [
    "nx-public-root min-h-screen min-w-0",
    isCapacitorApp ? "is-app-shell" : "",
    homeChrome ? "is-home-chrome" : "",
    homeChrome && headerSolid ? "is-header-solid" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <main className={rootClass}>
      <header
        className={`nx-public-header sticky top-0 z-50 [-webkit-tap-highlight-color:transparent] ${
          homeChrome
            ? headerSolid
              ? "border-b border-slate-200/90 bg-white/96 backdrop-blur-xl"
              : "border-transparent bg-white/80 backdrop-blur-xl"
            : "border-b border-slate-200/90 bg-white/90 backdrop-blur-xl"
        }`}
      >
        <div className="nx-public-header-row nx-public-shell relative flex min-w-0 flex-wrap items-center justify-between gap-2 py-2 sm:flex-nowrap sm:gap-2.5 sm:py-2.5 min-[1101px]:items-center min-[1101px]:gap-3 min-[1101px]:py-1.5">
          <NavHref
            href={homeHref}
            className="nx-public-brand relative z-20 flex min-w-0 items-center text-slate-900"
          >
            <PublicBrandLogo />
          </NavHref>

          <nav
            className={`nx-public-primary-nav pointer-events-none absolute left-1/2 top-1/2 z-10 hidden min-w-0 -translate-x-1/2 -translate-y-1/2 min-[1101px]:block ${isCapacitorApp && isAuthRoute ? "min-[1101px]:hidden" : ""}`}
            aria-label="Marketing"
          >
            <div className="pointer-events-auto relative inline-flex rounded-full border border-slate-200/90 bg-slate-100/90 p-[2px] shadow-[inset_0_1px_1px_rgba(15,23,42,0.05)]">
              {activeNavIndex >= 0 ? (
                <span
                  aria-hidden
                  className="pointer-events-none absolute bottom-[2px] left-[2px] top-[2px] rounded-full bg-white shadow-sm ring-1 ring-slate-200/40 transition-[transform,width] duration-200 ease-out motion-reduce:transition-none"
                  style={{
                    width:
                      nav.length === 1 ? "calc(100% - 4px)" : `calc((100% - 4px) / ${nav.length})`,
                    transform:
                      nav.length === 1 ? "translateX(0)" : `translateX(calc(${activeNavIndex} * 100%))`,
                  }}
                />
              ) : null}
              <div className="relative z-[1] inline-flex">
                {nav.map((item) => {
                  const isActive = item.label.toLowerCase() === activeLabel;
                  const cls = `rounded-full px-2.5 py-1 text-[11px] font-semibold leading-none text-slate-600 transition-colors min-[1101px]:px-3 min-[1101px]:py-[5px] min-[1101px]:text-[11px] ${
                    isActive ? "text-slate-900" : "hover:text-slate-800"
                  }`;
                  return (
                    <NavHref key={item.href} href={item.href} className={cls}>
                      {item.label}
                    </NavHref>
                  );
                })}
              </div>
            </div>
          </nav>

          <div
            className={`nx-public-header-actions relative z-20 flex min-w-0 w-full items-center justify-end gap-1.5 sm:w-auto sm:gap-1 min-[1101px]:gap-1 ${isCapacitorApp && isAuthRoute ? "hidden" : ""}`.trim()}
          >
            <button
              type="button"
              className="nx-public-menu-btn inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-slate-200 bg-white text-slate-700 min-[1101px]:hidden sm:h-11 sm:w-11"
              aria-expanded={effectiveMobileMenuOpen}
              aria-controls="public-mobile-nav"
              aria-label="Toggle menu"
              onClick={() => {
                if (effectiveMobileMenuOpen) {
                  setMobileMenuOpen(false);
                  return;
                }
                setMobileMenuPath(currentPath);
                setMobileMenuOpen(true);
              }}
            >
              <span className="sr-only">Menu</span>
              <span className="flex w-4 flex-col gap-[3px]">
                <span className="h-[2px] w-full bg-current" />
                <span className="h-[2px] w-full bg-current" />
                <span className="h-[2px] w-full bg-current" />
              </span>
            </button>
            {demoDeployment ? (
              <>
                <NavHref
                  href={sandboxStartHref({ source: "demo-header" })}
                  className={`nx-public-cta-secondary rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-slate-600 transition-colors hover:border-slate-300 hover:text-slate-900 min-[1101px]:px-2 min-[1101px]:py-1 min-[1101px]:text-[11px] ${
                    isAuthRoute ? "hidden" : "hidden sm:inline-flex"
                  }`}
                >
                  Explore Live Demo
                </NavHref>
                <NavHref
                  href={trialStartHref()}
                  className="nx-public-cta-primary inline-flex items-center justify-center rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11.5px] font-bold text-white transition-[background-color,transform] hover:-translate-y-px hover:bg-slate-800 min-[1101px]:px-2 min-[1101px]:py-1 min-[1101px]:text-[11px]"
                >
                  Start 7-Day Free Trial
                </NavHref>
              </>
            ) : showAuthHomeCta ? (
              <NavHref
                href={marketplaceHref("/")}
                className="nx-public-cta-secondary inline-flex rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-slate-600 transition-colors hover:border-slate-300 hover:text-slate-900 min-[1101px]:px-2 min-[1101px]:py-1 min-[1101px]:text-[11px]"
              >
                Home
              </NavHref>
            ) : isVerifyEmailRoute ? null : (
              <>
                <NavHref
                  href={appHref("/login")}
                  className="nx-public-cta-secondary hidden rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-slate-600 transition-colors hover:border-slate-300 hover:text-slate-900 sm:inline-flex min-[1101px]:px-2 min-[1101px]:py-1 min-[1101px]:text-[11px]"
                >
                  Log in
                </NavHref>
                <NavHref
                  href={marketplaceHref("/register")}
                  className="nx-public-cta-primary inline-flex items-center justify-center rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11.5px] font-bold text-white transition-[background-color,transform] hover:-translate-y-px hover:bg-slate-800 min-[1101px]:px-2 min-[1101px]:py-1 min-[1101px]:text-[11px]"
                >
                  Start free
                </NavHref>
              </>
            )}
          </div>
        </div>
        {effectiveMobileMenuOpen ? (
          <div
            id="public-mobile-nav"
            className="max-h-[min(72dvh,560px)] overflow-y-auto border-t border-slate-200 bg-white px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom,0px))] min-[1101px]:hidden"
          >
            <nav
              className="flex flex-col gap-1"
              aria-label="Mobile"
              onClick={(e) => {
                if ((e.target as HTMLElement).closest("a")) setMobileMenuOpen(false);
              }}
            >
              {nav.map((item) => {
                const isActive = item.label.toLowerCase() === activeLabel;
                return (
                  <NavHref
                    key={item.href}
                    href={item.href}
                    className={`rounded-[10px] px-3 py-3 text-[15px] font-semibold ${
                      isActive ? "bg-slate-100 text-slate-900" : "text-slate-600"
                    }`}
                  >
                    {item.label}
                  </NavHref>
                );
              })}
            </nav>
            <div className="mt-3 flex flex-col gap-2">
              {demoDeployment ? (
                <>
                  <NavHref
                    href={demoStartHref("tenant")}
                    className="inline-flex min-h-[42px] justify-center rounded-[10px] border border-slate-200 bg-white px-4 py-[9px] text-[13.5px] font-semibold text-slate-600"
                  >
                    Renter demo
                  </NavHref>
                  <NavHref
                    href={trialStartHref()}
                    className="inline-flex min-h-[42px] justify-center rounded-[10px] bg-slate-900 px-4 py-[9px] text-[13.5px] font-bold text-white"
                  >
                    Start 7-Day Free Trial
                  </NavHref>
                  <NavHref
                    href={sandboxStartHref({ source: "demo-mobile" })}
                    className="inline-flex min-h-[42px] justify-center rounded-[10px] border border-slate-200 bg-white px-4 py-[9px] text-[13.5px] font-semibold text-slate-600"
                  >
                    Explore Live Demo
                  </NavHref>
                  <NavHref
                    href={demoStartHref("tenant")}
                    className="inline-flex min-h-[42px] justify-center rounded-[10px] border border-slate-200 bg-white px-4 py-[9px] text-[13.5px] font-semibold text-slate-600"
                  >
                    Renter demo
                  </NavHref>
                </>
              ) : showAuthHomeCta ? (
                <NavHref
                  href={marketplaceHref("/")}
                  className="inline-flex min-h-[42px] justify-center rounded-[10px] border border-slate-200 bg-white px-4 py-[9px] text-[13.5px] font-semibold text-slate-600"
                >
                  Home
                </NavHref>
              ) : isVerifyEmailRoute ? null : (
                <>
                  <NavHref
                    href={appHref("/login")}
                    className="inline-flex min-h-[42px] justify-center rounded-[10px] border border-slate-200 bg-white px-4 py-[9px] text-[13.5px] font-semibold text-slate-600"
                  >
                    Log in
                  </NavHref>
                  <NavHref
                    href={marketplaceHref("/register")}
                    className="inline-flex min-h-[42px] justify-center rounded-[10px] bg-slate-900 px-4 py-[9px] text-[13.5px] font-bold text-white"
                  >
                    Start free
                  </NavHref>
                </>
              )}
            </div>
          </div>
        ) : null}
        {isCapacitorApp && isCapacitorLoginRegisterTabs ? (
          <div className="border-t border-slate-200 bg-white px-4 py-3">
            <nav className="mx-auto grid max-w-[420px] grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1">
              <Link
                href="/login"
                className={`rounded-[10px] px-3 py-2 text-center text-[13px] font-semibold ${
                  activeHref === "/login" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
                }`}
              >
                Login
              </Link>
              <Link
                href="/register"
                className={`rounded-[10px] px-3 py-2 text-center text-[13px] font-semibold ${
                  activeHref === "/register" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
                }`}
              >
                Sign up
              </Link>
            </nav>
          </div>
        ) : null}
      </header>

      {effectiveMobileMenuOpen ? (
        <button
          type="button"
          className="nx-public-mobile-backdrop min-[1101px]:hidden"
          aria-label="Close menu"
          onClick={() => setMobileMenuOpen(false)}
        />
      ) : null}

      {children}

      <footer className={`nx-public-footer border-t border-slate-200 bg-white ${isCapacitorApp && isAuthRoute ? "hidden" : ""}`}>
        <div className="nx-public-shell py-7 sm:py-9">
          <div className="grid items-start gap-7 sm:grid-cols-2 sm:gap-x-8 sm:gap-y-7 lg:grid-cols-[minmax(0,1.45fr)_repeat(4,minmax(0,1fr))] lg:gap-x-8 lg:gap-y-0 xl:gap-x-10">
            <div>
              <NavHref href={marketplaceHref("/")} className="inline-flex no-underline text-slate-900">
                <PublicBrandLogo compact />
              </NavHref>
              <p className="mt-2 max-w-[280px] text-[13px] leading-[1.4] text-slate-700">
                {NXRENT_TAGLINE}
              </p>
              <div className="mt-1.5 flex items-center gap-2">
                <span className="h-[5px] w-[5px] shrink-0 rounded-full bg-slate-900" />
                <span className="text-[12px] leading-none text-slate-700">7-day free trial · no credit card</span>
              </div>
            </div>

            <div>
              <div className="nx-public-footer-title mb-0.5 text-[10px] font-bold uppercase leading-none tracking-[0.14em] text-slate-600">Product</div>
              <ul className="nx-public-footer-links m-0 flex list-none flex-col gap-y-px p-0">
                <li>
                  <NavHref href={marketplaceHref("/industries")} className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                    Industries
                  </NavHref>
                </li>
                <li>
                  <NavHref href={marketplaceHref("/booth-rent")} className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                    Booth rent by city
                  </NavHref>
                </li>
                <li>
                  <NavHref href={marketplaceHref("/ca")} className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                    Canada
                  </NavHref>
                </li>
                <li>
                  <NavHref href={marketplaceHref("/features")} className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                    Features
                  </NavHref>
                </li>
                <li>
                  <NavHref href={marketplaceHref("/about")} className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                    About
                  </NavHref>
                </li>
                <li>
                  <NavHref href={marketplaceHref("/compare")} className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                    Compare
                  </NavHref>
                </li>
                {!demoDeployment ? (
                  <>
                    <li>
                      <NavHref href={marketplaceHref("/pricing")} className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                        Pricing
                      </NavHref>
                    </li>
                    <li>
                      <NavHref href={marketplaceHref("/register")} className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                        Get started
                      </NavHref>
                    </li>
                    <li>
                      <NavHref href={appHref("/login")} className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                        Sign in
                      </NavHref>
                    </li>
                  </>
                ) : (
                  <>
                    <li>
                      <NavHref href={trialStartHref()} className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                        Start 7-Day Free Trial
                      </NavHref>
                    </li>
                    <li>
                      <NavHref href={sandboxStartHref({ source: "footer" })} className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                        Explore Live Demo
                      </NavHref>
                    </li>
                    <li>
                      <NavHref href={demoStartHref("tenant")} className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                        Renter demo
                      </NavHref>
                    </li>
                    <li>
                      <NavHref href={sandboxStartHref({ source: "footer-ca", country: "CA" })} className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                        Canada live demo
                      </NavHref>
                    </li>
                    <li>
                      <NavHref href={bookDemoHref()} className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                        Book a walkthrough
                      </NavHref>
                    </li>
                    <li>
                      <NavHref href="/demo/ca" className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                        Canada demo page
                      </NavHref>
                    </li>
                  </>
                )}
              </ul>
            </div>

            <div>
              <div className="nx-public-footer-title mb-0.5 text-[10px] font-bold uppercase leading-none tracking-[0.14em] text-slate-600">Support</div>
              <ul className="nx-public-footer-links m-0 flex list-none flex-col gap-y-px p-0">
                <li>
                  <Link href="/contact-support" className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                    Contact us
                  </Link>
                </li>
                <li>
                  <NavHref href={appHref("/contact-support")} className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                    Support
                  </NavHref>
                </li>
                {!demoDeployment ? (
                  <li>
                    <NavHref href={marketplaceHref("/pricing")} className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                      Plan comparison
                    </NavHref>
                  </li>
                ) : null}
              </ul>
            </div>

            <div>
              <div className="nx-public-footer-title mb-0.5 text-[10px] font-bold uppercase leading-none tracking-[0.14em] text-slate-600">Legal</div>
              <ul className="nx-public-footer-links m-0 flex list-none flex-col gap-y-px p-0">
                <li>
                  <Link href="/terms" className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                    Terms of service
                  </Link>
                </li>
                <li>
                  <Link href="/privacy" className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                    Privacy policy
                  </Link>
                </li>
                <li>
                  <Link href="/legal/nxrent-payments" className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                    Online payments
                  </Link>
                </li>
                <li>
                  <Link href="/legal/sms-opt-in" className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                    SMS consent
                  </Link>
                </li>
                <li>
                  <Link href="/referral-program" className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                    Referral program
                  </Link>
                </li>
                <li>
                  <Link href="/roadtoowners" className="block py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950">
                    Road to 50
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <div className="nx-public-footer-title mb-0.5 text-[10px] font-bold uppercase leading-none tracking-[0.14em] text-slate-600">Social</div>
              <ul className="nx-public-footer-links m-0 flex list-none flex-col gap-y-px p-0">
                <li>
                  <a
                    href="https://www.facebook.com/profile.php?id=61563178472914"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 py-px text-[13px] leading-none text-slate-700 transition-colors hover:text-slate-950"
                    aria-label="NXRENT on Facebook"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="shrink-0">
                      <path d="M13.5 22v-8h2.7l.4-3h-3.1V9.1c0-.9.3-1.6 1.7-1.6H17V4.8c-.3 0-1.3-.1-2.4-.1-2.4 0-4 1.4-4 4.1V11H8v3h2.6v8h2.9z" />
                    </svg>
                    Facebook
                  </a>
                </li>
              </ul>
              <div className="mt-4">
                <div className="mb-2 text-[10px] font-bold uppercase leading-none tracking-[0.14em] text-slate-600">
                  Android app
                </div>
                <GooglePlayStoreBadge />
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-1.5 border-t border-slate-200 pt-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-1.5">
            <p className="text-[12px] font-medium text-slate-600">© {new Date().getFullYear()} NXRENT. All rights reserved.</p>
            <Link href="/contact-support" className="text-[12px] font-medium text-slate-700 transition-colors hover:text-slate-950">
              support@nxrent.com
            </Link>
          </div>
        </div>
      </footer>
    </main>
  );
}

export function AuthShell({
  eyebrow,
  title,
  body,
  bullets,
  children,
}: {
  eyebrow: string;
  title: string;
  body: string;
  bullets?: string[];
  children: React.ReactNode;
}) {
  const points = bullets?.filter(Boolean) ?? [];

  return (
    <div className="border-b border-slate-200 bg-[#fafafa]">
      <div className="nx-auth-shell nx-public-shell relative grid min-h-[calc(100dvh-72px)] gap-10 py-12 sm:gap-14 sm:py-16 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1fr)] lg:items-start">
        <section className="nx-auth-shell-copy max-w-xl lg:sticky lg:top-28 lg:pt-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
            {eyebrow}
          </p>
          <h1 className="mt-3 text-[clamp(1.85rem,3.8vw,2.75rem)] font-semibold leading-[1.1] tracking-[-0.035em] text-slate-900">
            {title}
          </h1>
          <p className="mt-4 max-w-md text-[15px] leading-7 text-slate-600">{body}</p>

          {points.length > 0 ? (
            <ul className="mt-8 max-w-md space-y-3.5 border-t border-slate-200 pt-7">
              {points.map((bullet) => (
                <li key={bullet} className="flex gap-3 text-[14px] leading-relaxed text-slate-600">
                  <span
                    className="mt-[0.45rem] h-1.5 w-1.5 shrink-0 rounded-full bg-slate-900"
                    aria-hidden
                  />
                  <span>{bullet}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <section className="nx-auth-shell-form">{children}</section>
      </div>
    </div>
  );
}
