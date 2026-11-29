"use client";

import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";
import {
  WORKSPACE_HUB_CLASS,
  WORKSPACE_HUB_SUBTITLE_CLASS,
  WORKSPACE_HUB_TITLE_CLASS,
} from "@/lib/workspace-ui";

type Props = {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  animate?: boolean;
  kicker?: ReactNode;
};

export function WorkspaceHubHeader({ title, subtitle, actions, animate = false, kicker }: Props) {
  const reduceMotion = useReducedMotion();
  const shouldAnimate = animate && !reduceMotion;
  const titleClassName = WORKSPACE_HUB_TITLE_CLASS;

  return (
    <div className={`${WORKSPACE_HUB_CLASS} mb-3 min-w-0 sm:mb-4`}>
      <div
        className={`flex w-full min-w-0 flex-col gap-3 sm:gap-4 ${actions ? "lg:flex-row lg:items-end lg:justify-between" : ""}`}
      >
        <div className="min-w-0 space-y-1">
          {kicker}
          {shouldAnimate ? (
            <motion.h1
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              className={titleClassName}
            >
              {title}
            </motion.h1>
          ) : (
            <h1 className={titleClassName}>{title}</h1>
          )}
          {subtitle ? <p className={WORKSPACE_HUB_SUBTITLE_CLASS}>{subtitle}</p> : null}
        </div>
        {actions ? <div className="nx-workspace-hub__actions min-w-0">{actions}</div> : null}
      </div>
    </div>
  );
}
