import Link from "next/link";
import { FileSignature, LayoutTemplate, Send, Settings2 } from "lucide-react";

type AgreementsWorkspace = "track" | "templates" | "create" | "admin";

const items = [
  {
    key: "track" as const,
    href: "/agreements",
    label: "Send & track",
    description: "Drafts, signatures, and completed leases",
    icon: Send,
  },
  {
    key: "templates" as const,
    href: "/agreements/templates",
    label: "Templates",
    description: "Starters, custom wording, and merge fields",
    icon: LayoutTemplate,
  },
  {
    key: "create" as const,
    href: "/agreements/new",
    label: "New agreement",
    description: "Choose a template and assign a tenant",
    icon: FileSignature,
  },
  {
    key: "admin" as const,
    href: "/properties/settings?tab=admin",
    label: "Admin",
    description: "Product features and host controls",
    icon: Settings2,
  },
];

export function AgreementsWorkspaceNav({ active }: { active: AgreementsWorkspace }) {
  return (
    <nav
      aria-label="Agreements workspace"
      className="grid gap-2 rounded-[var(--nx-radius-card,12px)] border border-slate-200/80 bg-white p-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:grid-cols-2 xl:grid-cols-4"
    >
      {items.map((item) => {
        const Icon = item.icon;
        const selected = item.key === active;
        return (
          <Link
            key={item.key}
            href={item.href}
            aria-current={selected ? "page" : undefined}
            className={`group flex min-w-0 items-center gap-3 rounded-xl border px-3.5 py-3 no-underline transition ${
              selected
                ? "border-blue-200 bg-blue-50 text-blue-900"
                : "border-transparent text-slate-700 hover:border-slate-200 hover:bg-slate-50"
            }`}
          >
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                selected
                  ? "bg-blue-600 text-white"
                  : "bg-slate-100 text-slate-500 group-hover:text-slate-700"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold">{item.label}</span>
              <span
                className={`mt-0.5 block text-[11px] leading-snug ${
                  selected ? "text-blue-700" : "text-slate-400"
                }`}
              >
                {item.description}
              </span>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
