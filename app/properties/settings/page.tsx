import { Suspense } from "react";
import { PropertiesSettingsClient } from "@/app/properties/_components/properties-settings-client";

export const metadata = { title: "Settings · NXRENT Properties" };

export default function PropertiesSettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[40vh] items-center justify-center text-sm text-slate-500">
          Loading settings…
        </div>
      }
    >
      <PropertiesSettingsClient />
    </Suspense>
  );
}
