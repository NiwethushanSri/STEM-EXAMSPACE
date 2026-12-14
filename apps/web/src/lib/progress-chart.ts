/** Phase 4B, Task 6: where the points of a progress line go on its chart. Percentage is the one measure every point has, so
 * the upright scale runs from 0 to 100; each dot is labelled with its grade, else its percentage. Plain numbers in, plain
 * numbers out: the component draws them. */

import type { ProgressPoint } from "@stem/shared";

/** Room around the plot for the axis numbers (left) and the dot labels (top). */
export const CHART_PADDING = { top: 24, right: 20, bottom: 28, left: 36 } as const;
const Y_TICKS = [0, 25, 50, 75, 100];

export type ChartDot = { x: number; y: number; label: string; differentPaper: boolean };
export type ChartGeometry = { dots: ChartDot[]; cohort: { x: number; y: number }[]; yTicks: number[] };

/** The dot's label: its grade, else its percentage to the nearest whole number. */
function labelOf(point: ProgressPoint): string {
  return point.grade ?? `${Math.round(point.percentage ?? 0)}%`;
}

/**
 * Dots (in the order given, left to right, evenly spaced) and the cohort's average where it is published. A point with no
 * percentage has nowhere to stand and is left out. The cohort's average is a mark, so it is drawn as its share of the
 * paper's maximum, on the same scale. `differentPaper` marks a point whose exam had no grade boundaries.
 */
export function chartGeometry(points: ProgressPoint[], width: number, height: number): ChartGeometry {
  const { top, right, bottom, left } = CHART_PADDING;
  const plotted = points.filter((p) => p.percentage !== null);
  const y = (percent: number) => height - bottom - (percent / 100) * (height - bottom - top);
  const x = (i: number) => (plotted.length === 1 ? (left + width - right) / 2 : left + (i * (width - right - left)) / (plotted.length - 1));
  return {
    dots: plotted.map((p, i) => ({ x: x(i), y: y(p.percentage as number), label: labelOf(p), differentPaper: p.grades === null })),
    cohort: plotted.flatMap((p, i) => (p.cohort && p.maxTotal > 0 ? [{ x: x(i), y: y((p.cohort.average / p.maxTotal) * 100) }] : [])),
    yTicks: Y_TICKS,
  };
}

/** The sentence a screen reader gets for the chart: the subject and level, and each point's grade or percentage. */
export function chartLabel(subject: string, levelName: string, points: ProgressPoint[]): string {
  const parts = points
    .filter((p) => p.percentage !== null)
    .map((p) => {
      const what = p.grade !== null ? `grade ${p.grade}` : `${Math.round(p.percentage as number)}%`;
      return p.grades === null ? `${what} (different paper)` : what;
    });
  return `Progress in ${levelName} ${subject}: ${parts.join(", then ")}.`;
}
