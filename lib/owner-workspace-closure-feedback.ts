export function buildOwnerWorkspaceClosureFeedback(opts: {
  workspaceName: string;
  supportEmail: string;
  inactive: boolean;
}) {
  const subject = `Workspace closure feedback - ${opts.workspaceName}`;
  const body = [
    `Workspace: ${opts.workspaceName}`,
    "",
    "What was the main reason you closed your workspace?",
    "What was difficult or missing?",
    "What could NXRENT have done better?",
  ].join("\n");

  return {
    prompt: opts.inactive
      ? "Was this closure expected?"
      : "Would you tell us why you closed?",
    href: `mailto:${opts.supportEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,
    subject,
    body,
  };
}
