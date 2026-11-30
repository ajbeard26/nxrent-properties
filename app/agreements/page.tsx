import { Suspense } from "react";
import { AppShell } from "@/app/_components/app-shell";
import { WorkspaceHubHeader } from "@/app/_components/workspace-hub-header";
import { WorkspaceHubChromeShell } from "@/app/_components/workspace-hub-primitives";
import { PROPERTIES_PORTAL_OWNER_NAV } from "@/lib/properties-owner-nav";
import { WORKSPACE_HUB_PAGE_CLASS } from "@/lib/workspace-ui";
import { AgreementsDashboard } from "./_components/agreements-dashboard";
import { AgreementsWorkspaceNav } from "./_components/agreements-workspace-nav";

export const metadata = { title: "Agreements · NXRENT Properties" };

export default function AgreementsPage() {
  return (
    <AppShell
      role="owner"
      navItems={PROPERTIES_PORTAL_OWNER_NAV}
      activeHref="/agreements"
      shellVariant="properties"
    >
      <div className="ambient-stage owner-tenant-workspace">
        <div className={WORKSPACE_HUB_PAGE_CLASS}>
          <WorkspaceHubChromeShell>
            <WorkspaceHubHeader
              kicker="Leases"
              title="Agreements"
              subtitle="Create, send, and track residential lease agreements."
            />
          </WorkspaceHubChromeShell>
          <div className="mt-4 space-y-4">
            <AgreementsWorkspaceNav active="track" />
            <Suspense
              fallback={
                <div className="rounded-[12px] border border-dashed border-slate-200 bg-white px-5 py-10 text-sm text-slate-500">
                  Loading agreements…
                </div>
              }
            >
              <AgreementsDashboard hideSignPlus />
            </Suspense>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
