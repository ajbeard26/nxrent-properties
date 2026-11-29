import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { WORKSPACE_EMPTY_STATE_CLASS } from "@/lib/workspace-ui";

type Props = {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
};

/** Shared empty state for owner/renter workspace panels. */
export function WorkspaceEmptyState({ icon: Icon, title, description, action, className = "" }: Props) {
  return (
    <div className={`${WORKSPACE_EMPTY_STATE_CLASS} ${className}`.trim()} role="status">
      {Icon ? (
        <span className="mb-1 flex h-10 w-10 items-center justify-center rounded-[var(--nx-radius-btn,10px)] bg-slate-100 text-slate-500">
          <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden />
        </span>
      ) : null}
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      {description ? <p className="max-w-md text-sm text-slate-500">{description}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
