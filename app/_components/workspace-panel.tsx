"use client";

import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";
import { WORKSPACE_PANEL_CLASS } from "@/lib/workspace-ui";

type Props = {
  children: ReactNode;
  className?: string;
  delay?: number;
  animate?: boolean;
  id?: string;
};

export function WorkspacePanel({ children, className = "", delay = 0, animate = false, id }: Props) {
  const reduceMotion = useReducedMotion();
  const cls = `${WORKSPACE_PANEL_CLASS} ${className}`.trim();

  if (!animate || reduceMotion) {
    return (
      <div id={id} className={cls}>
        {children}
      </div>
    );
  }

  return (
    <motion.div
      id={id}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, delay, ease: [0.22, 1, 0.36, 1] }}
      className={cls}
    >
      {children}
    </motion.div>
  );
}
