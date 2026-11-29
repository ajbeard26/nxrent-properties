"use client";

import type { Dispatch, SetStateAction } from "react";
import { useEffect } from "react";

const DEFAULT_MS = 9000;

/**
 * Clears a transient banner/message after ~9s. Browser `confirm()` cannot auto-close.
 */
export function useAutoDismissState(
  message: string,
  setMessage: Dispatch<SetStateAction<string>>,
  ms: number = DEFAULT_MS,
) {
  useEffect(() => {
    if (!message.trim()) return;
    const id = window.setTimeout(() => setMessage(""), ms);
    return () => window.clearTimeout(id);
  }, [message, setMessage, ms]);
}
