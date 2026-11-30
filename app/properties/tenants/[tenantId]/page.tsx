import { Suspense } from "react";
import { PropertyTenantProfileClient } from "@/app/properties/_components/property-tenant-profile-client";

export default async function PropertyTenantProfilePage({
  params,
}: {
  params: Promise<{ tenantId: string }>;
}) {
  const { tenantId } = await params;
  return (
    <Suspense fallback={<p className="p-6 text-sm text-slate-500">Loading tenant…</p>}>
      <PropertyTenantProfileClient tenantId={tenantId} />
    </Suspense>
  );
}
