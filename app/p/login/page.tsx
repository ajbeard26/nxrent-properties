import { redirect } from "next/navigation";

/** Owner-only entry; residents use the external tenant site via API. */
export default async function PropertiesPortalLoginRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const nextRaw = sp.next;
  const next = typeof nextRaw === "string" ? nextRaw : "";
  const q = next ? `?next=${encodeURIComponent(next)}` : "";
  redirect(`/p/owner/login${q}`);
}
