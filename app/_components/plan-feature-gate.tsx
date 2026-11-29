"use client";

import Link from "next/link";

type PlanFeatureGateProps = {
  badge?: string;
  title: string;
  description: string;
  bullets: string[];
  ctaHref?: string;
  ctaLabel?: string;
  /** Tighter card for embedding in forms (e.g. locations column). */
  compact?: boolean;
  /** Square corners (e.g. tenant profile Contracts / vault embeds). */
  square?: boolean;
};

/**
 * Centered upsell card (dashed border, GROWTH+ badge, bullets) for plan-gated features.
 */
export function PlanFeatureGate({
  badge = "GROWTH+",
  title,
  description,
  bullets,
  ctaHref = "/pricing",
  ctaLabel = "Upgrade to Growth →",
  compact = false,
  square = false,
}: PlanFeatureGateProps) {
  return (
    <div
      className="owner-plan-feature-gate"
      style={{
        padding: compact ? "28px 22px 32px" : "48px 32px",
        borderRadius: square ? 0 : 16,
        background: "linear-gradient(180deg, #eff6ff 0%, #f8fafc 100%)",
        border: "1px dashed #93c5fd",
        textAlign: "center",
        maxWidth: compact || square ? "100%" : 520,
        margin: square ? 0 : compact ? "0 0 12px" : "24px auto 40px",
      }}
    >
      <div
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          padding: "4px 12px",
          borderRadius: square ? 0 : 99,
          background: "#dbeafe",
          border: "1px solid #93c5fd",
          fontSize: 11,
          fontWeight: 800,
          letterSpacing: "0.08em",
          color: "#1d4ed8",
          textTransform: "uppercase",
          marginBottom: 20,
        }}
      >
        {badge}
      </div>
      <div
        style={{
          fontSize: 22,
          fontWeight: 700,
          color: "var(--saas-text, #0f172a)",
          marginBottom: 12,
          letterSpacing: "-0.02em",
        }}
      >
        {title}
      </div>
      <div
        style={{
          fontSize: 14,
          color: "var(--saas-muted, #64748b)",
          lineHeight: 1.7,
          marginBottom: 24,
        }}
      >
        {description}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 28 }}>
        {bullets.map((item) => (
          <div key={item} style={{ display: "flex", gap: 10, alignItems: "flex-start", textAlign: "left" }}>
            <div
              style={{
                width: 5,
                height: 5,
                borderRadius: "50%",
                background: "#2563eb",
                marginTop: 7,
                flexShrink: 0,
              }}
            />
            <span
              style={{
                fontSize: 13,
                color: "var(--saas-muted, #64748b)",
                lineHeight: 1.6,
              }}
            >
              {item}
            </span>
          </div>
        ))}
      </div>
      <Link
        href={ctaHref}
        className="inline-flex items-center justify-center rounded-xl bg-slate-900 px-6 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-slate-800"
        style={{
          borderRadius: square ? 0 : undefined,
          fontSize: 14,
          textDecoration: "none",
        }}
      >
        {ctaLabel}
      </Link>
    </div>
  );
}
