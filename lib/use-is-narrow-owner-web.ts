"use client";

import { useCallback, useSyncExternalStore } from "react";

/** True when viewport is at most `maxWidthPx` (renter profile billing / invoices mobile layouts). */
export function useIsNarrowOwnerWeb(maxWidthPx = 720): boolean {
  const query = `(max-width: ${maxWidthPx}px)`;
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (typeof window === "undefined") return () => {};
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onStoreChange);
      return () => mql.removeEventListener("change", onStoreChange);
    },
    [query],
  );
  const getSnapshot = useCallback(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia(query).matches;
  }, [query]);
  const getServerSnapshot = () => false;
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
