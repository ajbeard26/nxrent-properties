import { NextResponse } from "next/server";
import { isDemoSessionUser } from "@/lib/demo-sandbox";
import { isActiveGuidedSandbox } from "@/lib/guided-sandbox";

export function blockDemoMutation(
  user: {
    email?: string | null;
    salonOwner?: {
      email?: string | null;
      isGuidedSandbox?: boolean | null;
      sandboxConvertedAt?: Date | null;
    } | null;
    tenant?: { email?: string | null } | null;
  },
  message: string,
): NextResponse | null {
  // Guided sandboxes may mutate in-app demo actions (payments test mode, WOs, etc.).
  if (isActiveGuidedSandbox(user.salonOwner)) return null;
  if (!isDemoSessionUser(user)) return null;
  return NextResponse.json({ error: message, demoMode: true }, { status: 403 });
}

/** Block NXRENT SaaS checkout / real plan charges until the sandbox converts. */
export function blockSandboxSaasBilling(
  owner: {
    isGuidedSandbox?: boolean | null;
    sandboxConvertedAt?: Date | null;
  } | null | undefined,
  message = "Create your workspace before starting a paid NXRENT plan.",
): NextResponse | null {
  if (!isActiveGuidedSandbox(owner)) return null;
  return NextResponse.json({ error: message, guidedSandbox: true }, { status: 403 });
}
