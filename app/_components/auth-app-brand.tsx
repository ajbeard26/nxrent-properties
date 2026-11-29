import { NXRENT_BRAND_NAME, NXRENT_LOGO_MARK_PATH, NXRENT_PRODUCT_LINE } from "@/lib/brand";

/** Compact NXRENT mark for Capacitor auth screens (login / register). */
export function AuthAppBrand() {
  return (
    <div className="app-auth-brand">
      <img
        src={NXRENT_LOGO_MARK_PATH}
        alt=""
        aria-hidden="true"
        width={34}
        height={34}
        className="h-[34px] w-[34px] shrink-0"
      />
      <div className="app-auth-brand-text">
        <div className="app-auth-brand-name">{NXRENT_BRAND_NAME}</div>
        <div className="app-auth-brand-tag">{NXRENT_PRODUCT_LINE}</div>
      </div>
    </div>
  );
}
