export function DashboardKpiCard({
  label,
  value,
  sub,
  tone,
  progressPct,
  trend,
}: {
  label: string;
  value: string;
  sub: string;
  tone?: "warn" | "danger" | "success";
  progressPct?: number;
  trend?: { text: string; positive: boolean };
}) {
  const toneClass =
    tone === "warn"
      ? "dashboard-kpi-card--warn"
      : tone === "danger"
        ? "dashboard-kpi-card--danger"
        : tone === "success"
          ? "dashboard-kpi-card--success"
          : "";

  const pct =
    typeof progressPct === "number"
      ? Math.min(100, Math.max(0, progressPct))
      : null;

  return (
    <div className={`dashboard-kpi-card${toneClass ? ` ${toneClass}` : ""}`}>
      <p className="dashboard-kpi-card__label">{label}</p>
      <p className="dashboard-kpi-card__value">{value}</p>
      {trend ? (
        <div
          className={`dashboard-kpi-card__trend ${trend.positive ? "dashboard-kpi-card__trend--up" : "dashboard-kpi-card__trend--down"}`}
        >
          <span className="dashboard-kpi-card__trend-ico" aria-hidden>
            {trend.positive ? "↗" : "↘"}
          </span>
          {trend.text}
        </div>
      ) : null}
      <p className="dashboard-kpi-card__sub">{sub}</p>
      {pct !== null ? (
        <div className="dashboard-kpi-card__progress-track" aria-hidden>
          <div className="dashboard-kpi-card__progress-fill" style={{ width: `${pct}%` }} />
        </div>
      ) : null}
    </div>
  );
}
