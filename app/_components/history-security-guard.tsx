"use client";

import { useEffect } from "react";
import { isProtectedBrowserPath } from "@/lib/protected-browser-paths";

export function HistorySecurityGuard() {
  useEffect(() => {
    function onPageShow(event: PageTransitionEvent) {
      if (!event.persisted) return;
      if (!isProtectedBrowserPath(window.location.pathname)) return;
      window.location.reload();
    }

    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  return null;
}
