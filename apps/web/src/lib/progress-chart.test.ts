import { describe, expect, it } from "vitest";
import type { ProgressPoint } from "@stem/shared";
import { chartGeometry, chartLabel, CHART_PADDING } from "./progress-chart";

const point = (o: Partial<ProgressPoint> = {}): ProgressPoint => ({
  bookingId: "b", examId: "e", examTitle: "Mock", paper: "Paper 1", subjectId: 1, subject: "Physics", level: "gcse", seriesId: null,
  startsAt: "2026-11-20T09:00:00.000Z", sitting: "home", status: "present", total: 40, maxTotal: 80, percentage: 50, grade: "5",
  grades: ["9", "5"], rank: null, rankCohort: null, cohort: null, publishedAt: "2026-11-25T10:00:00.000Z", version: 1, remarked: false, questions: [], ...o,
});

describe("chartGeometry", () => {
  it("chart_scale_runs_0_to_100", () => {
    const g = chartGeometry([point({ percentage: 0 }), point({ percentage: 100 })], 400, 200);
    const top = CHART_PADDING.top;
    const bottom = 200 - CHART_PADDING.bottom;
    expect(g.dots[0].y).toBe(bottom);
    expect(g.dots[1].y).toBe(top);
    expect(g.yTicks).toEqual([0, 25, 50, 75, 100]);
    const half = chartGeometry([point({ percentage: 50 })], 400, 200);
    expect(half.dots[0].y).toBe((top + bottom) / 2);
  });

  it("spreads points left to right in order, inside the padding", () => {
    const g = chartGeometry([point(), point(), point()], 400, 200);
    expect(g.dots[0].x).toBe(CHART_PADDING.left);
    expect(g.dots[2].x).toBe(400 - CHART_PADDING.right);
    expect(g.dots[1].x).toBeGreaterThan(g.dots[0].x);
    expect(g.dots[1].x).toBeLessThan(g.dots[2].x);
    const one = chartGeometry([point()], 400, 200);
    expect(one.dots[0].x).toBe((CHART_PADDING.left + 400 - CHART_PADDING.right) / 2);
  });

  it("chart_labels_grade_or_percentage_and_flags_different_paper", () => {
    const g = chartGeometry(
      [point({ grade: "6", grades: ["9", "6"] }), point({ grade: null, grades: null, percentage: 71.4 }), point({ grade: null, grades: ["9", "6"], percentage: 62 })],
      400,
      200,
    );
    expect(g.dots.map((d) => d.label)).toEqual(["6", "71%", "62%"]);
    expect(g.dots.map((d) => d.differentPaper)).toEqual([false, true, false]);
  });

  it("leaves out a point with no percentage and draws the cohort average as a share of the paper", () => {
    const g = chartGeometry(
      [point({ percentage: null }), point({ percentage: 60, cohort: { present: 9, average: 40, lowerQuartile: 30, upperQuartile: 50 } })],
      400,
      200,
    );
    expect(g.dots).toHaveLength(1);
    expect(g.cohort).toHaveLength(1);
    const bottom = 200 - CHART_PADDING.bottom;
    const top = CHART_PADDING.top;
    expect(g.cohort[0].y).toBe(bottom - (50 / 100) * (bottom - top));
  });

  it("is empty for no points", () => {
    expect(chartGeometry([], 400, 200)).toEqual({ dots: [], cohort: [], yTicks: [0, 25, 50, 75, 100] });
  });
});

describe("chartLabel", () => {
  it("names the subject, level and each point's grade or percentage", () => {
    const text = chartLabel("Physics", "GCSE", [point({ grade: "6" }), point({ grade: null, grades: null, percentage: 71 })]);
    expect(text).toBe("Progress in GCSE Physics: grade 6, then 71% (different paper).");
    expect(chartLabel("Physics", "GCSE", [point({ grade: "6" })])).toBe("Progress in GCSE Physics: grade 6.");
  });
});
