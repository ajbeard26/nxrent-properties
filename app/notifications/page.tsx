import { redirect } from "next/navigation";
import { canAccessOwnerWorkspaceBrowser } from "@/lib/owner-workspace-browser-access";
import { isPropertiesPortalRequestHost } from "@/lib/properties-portal-host";
import { requirePropertiesOwnerPage } from "@/lib/require-properties-owner-page";
import { getSessionUser } from "@/lib/session";
import NotificationsWorkspace from "./notifications-workspace";

export default async function NotificationsPage() {
  if (await isPropertiesPortalRequestHost()) {
    await requirePropertiesOwnerPage({ nextPath: "/notifications" });
    return <NotificationsWorkspace />;
  }

  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }
  if (user.role === "ADMIN") {
    redirect("/admin/support");
  }
  const ownerWorkspace =
    user.role === "OWNER" ||
    (user.role === "TENANT" && (await canAccessOwnerWorkspaceBrowser(user)));
  if (!ownerWorkspace) {
    if (user.role === "TENANT") {
      redirect("/portal/notifications");
    }
    redirect("/dashboard");
  }

  return <NotificationsWorkspace />;
}
