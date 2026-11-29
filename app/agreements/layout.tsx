import { requirePropertiesOwnerPage } from "@/lib/require-properties-owner-page";

export default async function AgreementsLayout({ children }: { children: React.ReactNode }) {
  await requirePropertiesOwnerPage({ nextPath: "/agreements" });
  return children;
}
