import {
  ADMIN_TOOLS_SECTION_META,
  isAdminToolsSection,
} from "@/lib/admin-nav";

/** Top bar title + subtitle for the admin shell (pathname-driven). */
export function deriveAdminPageHeader(pathname: string): {
  title: string;
  subtitle: string;
} {
  const p = (pathname || "/admin").replace(/\/$/, "") || "/admin";
  if (p === "/admin") {
    return {
      title: "Platform Overview",
      subtitle: "Monitor NXRENT operations, subscriptions, owners, and platform performance.",
    };
  }
  if (p === "/admin/clients/former-customers" || p.startsWith("/admin/clients/former-customers/")) {
    return { title: "Former Customers", subtitle: "Closed accounts, promotion eligibility, and deletion progress." };
  }
  if (p === "/admin/workspaces/closures" || p.startsWith("/admin/workspaces/closures/")) {
    return { title: "Closures & Feedback", subtitle: "Workspace closures, owner feedback, and cancellation status." };
  }
  if (p.startsWith("/admin/clients")) {
    return {
      title: "Owners",
      subtitle: "Owners, renters, workspaces, and account status.",
    };
  }
  if (p.startsWith("/admin/disputes")) {
    return {
      title: "Disputes",
      subtitle: "Stripe evidence packets by owner workspace.",
    };
  }
  if (p === "/admin/ai-support") return { title: "Support", subtitle: "Tickets, AI conversations, and assistant tools." };
  if (p.startsWith("/admin/support")) {
    const parts = p.split("/").filter(Boolean);
    if (parts.length > 2) {
      return {
        title: "Ticket",
        subtitle: "Thread, status, notes, and replies.",
      };
    }
    return {
      title: "Support",
      subtitle: "Tickets, AI conversations, knowledge, and assistant settings.",
    };
  }
  if (p.startsWith("/admin/meetings")) {
    return {
      title: "Meetings",
      subtitle: "Hours, Teams walkthroughs, and bookable links for new owners.",
    };
  }
  if (p.startsWith("/admin/profile")) {
    return {
      title: "Profile",
      subtitle: "Your staff profile and sign-in.",
    };
  }
  if (p.startsWith("/admin/notifications")) {
    return {
      title: "Notifications",
      subtitle: "Security alerts and staff updates.",
    };
  }
  if (p.startsWith("/admin/tools")) {
    const parts = p.split("/").filter(Boolean);
    const section = parts[2];
    if (!section) {
      return {
        title: "Action Center",
        subtitle: "Billing, collections, queues, and platform ops.",
      };
    }
    if (isAdminToolsSection(section)) {
      const m = ADMIN_TOOLS_SECTION_META[section];
      return { title: m.title, subtitle: m.subtitle };
    }
    return { title: "Tools", subtitle: "NXrent tools." };
  }
  if (p.startsWith("/admin/referrals")) {
    return {
      title: "Referrals",
      subtitle: "Invites, reward months, and signup status.",
    };
  }
  if (p.startsWith("/admin/feature-flags")) {
    return {
      title: "Flags",
      subtitle: "Checkout and autopay kill switches.",
    };
  }
  if (p.startsWith("/admin/owners")) {
    return {
      title: "Owner workspace",
      subtitle: "Read-only support view.",
    };
  }
  if (p.startsWith("/admin/email")) {
    return { title: "Email", subtitle: "Redirecting to email tools…" };
  }
  return { title: "Admin", subtitle: "NXrent staff console." };
}

/** Breadcrumb current segment (after Dashboard) for admin top bar. */
export function adminBreadcrumbCurrentPage(pathname: string): string {
  const p = (pathname || "/admin").replace(/\/$/, "") || "/admin";
  if (p === "/admin") return "Dashboard";
  if (p === "/admin/clients/former-customers" || p.startsWith("/admin/clients/former-customers/")) return "Former Customers";
  if (p === "/admin/workspaces/closures" || p.startsWith("/admin/workspaces/closures/")) return "Closures & Feedback";
  if (p.startsWith("/admin/clients")) return "Owners";
  if (p.startsWith("/admin/disputes")) return "Disputes";
  if (p.startsWith("/admin/support")) {
    const parts = p.split("/").filter(Boolean);
    if (parts.length > 2) return "Support · Ticket";
    return "Support";
  }
  if (p.startsWith("/admin/profile")) return "Profile";
  if (p.startsWith("/admin/notifications")) return "Notifications";
  if (p.startsWith("/admin/tools")) {
    const parts = p.split("/").filter(Boolean);
    const section = parts[2];
    if (!section) return "Tools";
    if (isAdminToolsSection(section)) {
      return `Tools · ${ADMIN_TOOLS_SECTION_META[section].title}`;
    }
    return "Tools";
  }
  if (p.startsWith("/admin/referrals")) return "Referrals";
  if (p.startsWith("/admin/feature-flags")) return "Flags";
  if (p.startsWith("/admin/owners")) return "Owner workspace";
  if (p.startsWith("/admin/email")) return "Email";
  return "Console";
}
