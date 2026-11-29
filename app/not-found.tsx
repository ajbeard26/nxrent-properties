import type { Metadata } from "next";
import Link from "next/link";
import { NXRENT_BRAND_NAME, NXRENT_PRODUCT_LINE } from "@/lib/brand";
import styles from "./not-found.module.css";

export const metadata: Metadata = {
  title: "Page not found",
  description: `That page does not exist on ${NXRENT_BRAND_NAME}.`,
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <main className={styles.root}>
      <div className={styles.veil} aria-hidden />
      <div className={styles.glow} aria-hidden />

      <div className={styles.stage}>
        <Link href="/" className={styles.brand} aria-label={`${NXRENT_BRAND_NAME} home`}>
          <svg width="30" height="27" viewBox="0 0 100 90" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
            <polygon points="2,4 14,4 14,70 2,70" fill="currentColor" />
            <polygon points="14,4 48,70 36,70 2,4" fill="currentColor" />
            <polygon points="36,4 48,4 48,70 36,70" fill="currentColor" />
            <polygon points="56,4 68,4 94,70 82,70" fill="currentColor" />
            <polygon points="82,4 94,4 68,70 56,70" fill="currentColor" />
            <polygon points="68,32 80,32 80,46 68,46" fill="#070d10" />
          </svg>
          <span>{NXRENT_BRAND_NAME}</span>
        </Link>

        <p className={styles.code} aria-hidden>
          404
        </p>

        <h1 className={styles.title}>We couldn&apos;t find that page.</h1>
        <p className={styles.lede}>
          The link may be outdated or mistyped. Return home, or sign in to your workspace.
        </p>

        <div className={styles.actions}>
          <Link href="/" className={`${styles.btn} ${styles.btnPrimary}`}>
            Back to home
          </Link>
          <Link href="/login" className={`${styles.btn} ${styles.btnSecondary}`}>
            Sign in
          </Link>
        </div>

        <p className={styles.foot}>{NXRENT_PRODUCT_LINE}</p>
      </div>
    </main>
  );
}
