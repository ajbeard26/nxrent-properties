import { NXRENT_ANDROID_PLAY_STORE_URL } from "@/lib/mobile-app-urls";

/** Compact Google Play badge sized for the public footer. */
export function GooglePlayStoreBadge({ className = "" }: { className?: string }) {
  return (
    <a
      href={NXRENT_ANDROID_PLAY_STORE_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={`group inline-flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-950 px-3 py-2 transition hover:border-slate-300 hover:bg-black ${className}`.trim()}
      aria-label="Get NXRENT on Google Play"
    >
      <svg
        width="22"
        height="24"
        viewBox="0 0 22 24"
        fill="none"
        aria-hidden
        className="shrink-0"
      >
        <path d="M1.1 1.05C.7 1.28.45 1.72.45 2.28v19.44c0 .56.25 1 .65 1.23l10.2-10.95L1.1 1.05Z" fill="#00F076" />
        <path d="M15.55 14.55 12.3 11.95 1.1 22.95c.2.12.44.18.7.18.28 0 .55-.08.8-.22l12.95-7.36-0-.01Z" fill="#FF3A44" />
        <path d="M15.55 9.45 2.6 2.09A1.55 1.55 0 0 0 1.8 1.87c-.26 0-.5.06-.7.18L12.3 12.05l3.25-2.6Z" fill="#32BBFF" />
        <path d="M12.3 11.95 15.55 9.45l3.05 1.74c1.1.63 1.1 1.65 0 2.28l-3.05 1.74-3.25-2.6Z" fill="#FFB900" />
      </svg>
      <span className="flex min-w-0 flex-col leading-none">
        <span className="text-[9px] font-medium uppercase tracking-[0.08em] text-white/70">
          Get it on
        </span>
        <span className="mt-1 text-[13px] font-semibold tracking-[-0.01em] text-white">
          Google Play
        </span>
      </span>
    </a>
  );
}
