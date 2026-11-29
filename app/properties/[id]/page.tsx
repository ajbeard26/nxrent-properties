import { Suspense } from "react";
import { PropertyDetailClient } from "@/app/properties/_components/property-detail-client";

export default async function PropertyDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <Suspense fallback={<p className="p-6 text-sm text-slate-500">Loading property…</p>}>
      <PropertyDetailClient propertyId={id} />
    </Suspense>
  );
}
