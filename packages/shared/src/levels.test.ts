import { describe, expect, it } from "vitest";
import { EXAM_LEVELS, isExamLevel, levelLabel } from "./levels";

describe("exam levels (4B Task 3)", () => {
  it("levels_in_order_with_labels", () => {
    expect(EXAM_LEVELS).toEqual([
      { value: "year_8", label: "Year 8" },
      { value: "year_9", label: "Year 9" },
      { value: "gcse", label: "GCSE" },
      { value: "a_level", label: "A level" },
      { value: "entrance", label: "Entrance" },
    ]);
    expect(levelLabel("a_level")).toBe("A level");
    expect(levelLabel("year_8")).toBe("Year 8");
  });
  it("knows a level from anything else", () => {
    expect(isExamLevel("gcse")).toBe(true);
    expect(isExamLevel("GCSE")).toBe(false);
    expect(isExamLevel("")).toBe(false);
    expect(isExamLevel(null)).toBe(false);
    expect(isExamLevel(8)).toBe(false);
    expect(isExamLevel("toString")).toBe(false);
  });
});
