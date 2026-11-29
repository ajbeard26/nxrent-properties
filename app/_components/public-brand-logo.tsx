import {
  NXRENT_BRAND_NAME,
  NXRENT_LOGO_MARK_PATH,
  NXRENT_TAGLINE,
} from "@/lib/brand";

/** Compact NX monogram + wordmark for public header / footer. */
export function PublicBrandLogo({
  compact = false,
  showTagline = true,
}: {
  compact?: boolean;
  showTagline?: boolean;
}) {
  return (
    <span className="flex min-w-0 items-center gap-2 text-slate-900 sm:gap-2.5">
      <img
        src={NXRENT_LOGO_MARK_PATH}
        alt=""
        aria-hidden="true"
        width={32}
        height={32}
        className={
          compact
            ? "h-7 w-7 shrink-0"
            : "h-7 w-7 shrink-0 sm:h-8 sm:w-8 min-[1101px]:h-7 min-[1101px]:w-7"
        }
      />
      <span className="min-w-0">
        <span
          className={
            compact
              ? "block text-[15px] font-extrabold tracking-[-0.04em]"
              : "block text-[14px] font-extrabold leading-none tracking-[-0.045em] sm:text-[15px]"
          }
        >
          {NXRENT_BRAND_NAME}
        </span>
        {showTagline && !compact ? (
          <span className="mt-1 hidden text-[7.5px] font-semibold leading-none tracking-[0.04em] text-slate-500 min-[1101px]:block">
            {NXRENT_TAGLINE}
          </span>
        ) : null}
      </span>
    </span>
  );
}
