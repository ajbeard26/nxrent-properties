import { requirePropertiesOwnerPage } from "@/lib/require-properties-owner-page";

export default async function PropertiesLayout({ children }: { children: React.ReactNode }) {
  await requirePropertiesOwnerPage({ nextPath: "/properties" });
  return children;
}
