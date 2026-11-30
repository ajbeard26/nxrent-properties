import { Suspense } from "react";
import { AppShell } from "@/app/_components/app-shell";
import { WorkspaceHubHeader } from "@/app/_components/workspace-hub-header";
import { WorkspaceHubChromeShell } from "@/app/_components/workspace-hub-primitives";
import { PROPERTIES_PORTAL_OWNER_NAV } from "@/lib/properties-owner-nav";
import { WORKSPACE_HUB_PAGE_CLASS } from "@/lib/workspace-ui";
import { NewAgreementClient } from "../_components/new-agreement-client";
import { AgreementsWorkspaceNav } from "../_components/agreements-workspace-nav";

export const metadata = { title: "New agreement · NXRENT Properties" };

export default function NewAgreementPage() {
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
              title="New agreement"
              subtitle="Start from a template. Not legal advice — have an attorney review before use."
            />
          </WorkspaceHubChromeShell>
          <div className="mt-4 space-y-4">
            <AgreementsWorkspaceNav active="create" />
            <Suspense
              fallback={
                <div className="rounded-[12px] border border-slate-200 bg-white p-8 text-sm text-slate-500">
                  Loading…
                </div>
              }
            >
              <NewAgreementClient />
            </Suspense>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
