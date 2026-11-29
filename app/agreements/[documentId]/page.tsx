import { AppShell } from "@/app/_components/app-shell";
import { WorkspaceHubHeader } from "@/app/_components/workspace-hub-header";
import { WorkspaceHubChromeShell } from "@/app/_components/workspace-hub-primitives";
import { PROPERTIES_PORTAL_OWNER_NAV } from "@/lib/properties-owner-nav";
import { WORKSPACE_HUB_PAGE_CLASS } from "@/lib/workspace-ui";
import { AgreementBuilderClient } from "../_components/agreement-builder-client";

export const metadata = { title: "Agreement · NXRENT Properties" };

export default async function AgreementDocumentPage({
  params,
}: {
  params: Promise<{ documentId: string }>;
}) {
  const { documentId } = await params;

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
              title="Agreement builder"
              subtitle="Edit draft content, send for e-signature, and download the completed PDF."
            />
          </WorkspaceHubChromeShell>
          <AgreementBuilderClient documentId={documentId} />
        </div>
      </div>
    </AppShell>
  );
}
