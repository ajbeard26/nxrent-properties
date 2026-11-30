import { AppShell } from "@/app/_components/app-shell";
import { WorkspaceHubHeader } from "@/app/_components/workspace-hub-header";
import { WorkspaceHubChromeShell } from "@/app/_components/workspace-hub-primitives";
import { PROPERTIES_PORTAL_OWNER_NAV } from "@/lib/properties-owner-nav";
import { WORKSPACE_HUB_PAGE_CLASS } from "@/lib/workspace-ui";
import { TemplatesClient } from "../_components/templates-client";
import { AgreementsWorkspaceNav } from "../_components/agreements-workspace-nav";

export const metadata = { title: "Templates · NXRENT Properties" };

export default function AgreementTemplatesPage() {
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
              title="Templates"
              subtitle="Reusable lease templates for your portfolio."
            />
          </WorkspaceHubChromeShell>
          <div className="mt-4 space-y-4">
            <AgreementsWorkspaceNav active="templates" />
            <TemplatesClient />
          </div>
        </div>
      </div>
    </AppShell>
  );
}
