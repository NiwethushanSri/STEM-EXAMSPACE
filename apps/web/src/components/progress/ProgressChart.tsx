import { levelLabel, type ProgressPoint } from "@stem/shared";
import { CHART_PADDING, chartGeometry, chartLabel } from "@/lib/progress-chart";

const WIDTH = 480;
const HEIGHT = 220;
const MAX_DATE_LABELS = 8;
// DESIGN.md: the marks line is the one blue; the cohort is a dotted muted line. These are the tokens' own values.
const BLUE = "#1f64ae";
const MUTED = "#5a6382";
const INK = "#10224f";
const GRID = "#e3e6ec";
const NUMBERS = { fontVariantNumeric: "tabular-nums" } as const;

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" });

/**
 * One progress line drawn by hand: percentage on an upright scale from 0 to 100, a solid blue line through filled dots
 * (a diamond for a paper with no grade boundaries), each labelled with its grade or percentage, and where the exam's
 * average was published a dotted muted line. The sentence for screen readers names the subject, the level and each point.
 */
export function ProgressChart({ points }: { points: ProgressPoint[] }) {
  if (points.length === 0) return null;
  const { subject, level } = points[0];
  const g = chartGeometry(points, WIDTH, HEIGHT);
  const plotted = points.filter((p) => p.percentage !== null);
  const bottom = HEIGHT - CHART_PADDING.bottom;
  const y = (tick: number) => bottom - (tick / 100) * (bottom - CHART_PADDING.top);
  const path = (list: { x: number; y: number }[]) => list.map((d) => `${d.x},${d.y}`).join(" ");
  return (
    <svg
      data-testid="progress-chart"
      role="img"
      aria-label={chartLabel(subject, level ? levelLabel(level) : "", points)}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="h-auto w-full max-w-full rounded-lg border border-slate-200 bg-white"
    >
      {g.yTicks.map((tick) => (
        <g key={tick}>
          <line x1={CHART_PADDING.left} x2={WIDTH - CHART_PADDING.right} y1={y(tick)} y2={y(tick)} stroke={GRID} strokeWidth={1} />
          <text x={CHART_PADDING.left - 6} y={y(tick) + 4} textAnchor="end" fontSize={11} fill={MUTED} style={NUMBERS}>
            {tick}
          </text>
        </g>
      ))}
      {g.cohort.length > 1 && <polyline points={path(g.cohort)} fill="none" stroke={MUTED} strokeWidth={2} strokeDasharray="1 5" strokeLinecap="round" />}
      {g.cohort.length === 1 && <circle cx={g.cohort[0].x} cy={g.cohort[0].y} r={2.5} fill={MUTED} />}
      {g.dots.length > 1 && <polyline points={path(g.dots)} fill="none" stroke={BLUE} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />}
      {g.dots.map((d, i) => (
        <g key={i}>
          {d.differentPaper ? (
            <rect x={d.x - 5} y={d.y - 5} width={10} height={10} fill={BLUE} transform={`rotate(45 ${d.x} ${d.y})`} />
          ) : (
            <circle cx={d.x} cy={d.y} r={5} fill={BLUE} />
          )}
          <text x={d.x} y={d.y - 11} textAnchor="middle" fontSize={12} fontWeight={700} fill={INK} style={NUMBERS}>
            {d.label}
          </text>
          {g.dots.length <= MAX_DATE_LABELS && (
            <text x={d.x} y={HEIGHT - 8} textAnchor="middle" fontSize={11} fill={MUTED} style={NUMBERS}>
              {shortDate(plotted[i].startsAt)}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}
