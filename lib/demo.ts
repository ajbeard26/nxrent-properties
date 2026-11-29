import { normalizeDemoMarket } from "@/lib/demo-data";

export type DemoRole = "owner" | "tenant";
export const DEMO_COOKIE_NAME = "nxrent_demo_role";

export function normalizeDemoRole(value: string | null | undefined): DemoRole | null {
  if (value === "owner" || value === "tenant") return value;
  return null;
}

export { normalizeDemoMarket };
