"use client";

import { useLayoutEffect, useState } from "react";
import { isLegacyNativeWebShellHint } from "@/lib/capacitor-native";

/** True after layout when a legacy native web-shell hint is present. */
export function useCapacitorNative(): boolean {
  const [native, setNative] = useState(false);
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNative(isLegacyNativeWebShellHint());
  }, []);
  return native;
}
