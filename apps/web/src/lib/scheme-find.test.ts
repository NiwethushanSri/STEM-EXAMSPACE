import { describe, expect, it } from "vitest";
import { findScheme, labelPattern, linesOf, type SchemePageText } from "./scheme-find";

const page = (n: number, ...lines: string[]): SchemePageText => ({ page: n, lines: lines.map((text, i) => ({ text, y: (i + 1) / 10 })) });

describe("labelPattern", () => {
  const hits = (label: string, line: string) => labelPattern(label)!.test(line);

  it("matches a question number at the start of a line, with or without Question or Q", () => {
    expect(hits("2", "2 Explains why")).toBe(true);
    expect(hits("2", "Question 2 (4 marks)")).toBe(true);
    expect(hits("2", "Q2 Uses V = IR")).toBe(true);
    expect(hits("2", "Q. 2 Uses V = IR")).toBe(true);
    expect(hits("2", "02 Uses V = IR")).toBe(true);
    expect(hits("2", "2(a) Names")).toBe(true);
  });

  it("does not match a longer number, a decimal, a mark or a later letter", () => {
    expect(hits("2", "21 Explains")).toBe(false);
    expect(hits("2", "2.5 kg")).toBe(false);
    expect(hits("2", "2 marks for a clear answer")).toBe(false);
    expect(hits("2", "2b Names")).toBe(false);
    expect(hits("2", "M2 (1 mark)")).toBe(false);
    expect(hits("2", "Total 2")).toBe(false);
  });

  it("matches parts with or without brackets and spaces", () => {
    expect(hits("2(b)(i)", "2(b)(i) R = V / I")).toBe(true);
    expect(hits("2(b)(i)", "2 (b) (i) R = V / I")).toBe(true);
    expect(hits("2(b)(i)", "2bi R = V / I")).toBe(true);
    expect(hits("2(b)(i)", "2(b)(ii) R = V / I")).toBe(false);
    expect(hits("2(b)", "2(c) Names")).toBe(false);
  });

  it("takes labels with dots as printed", () => {
    expect(hits("01.1", "01.1 Uses the equation")).toBe(true);
    expect(hits("01.1", "01.12 Uses the equation")).toBe(false);
  });
});

describe("findScheme", () => {
  const pdf = [
    page(1, "GCSE Physics Mock - Paper 1", "Mark scheme", "Question 1 (5 marks)", "M1 (1 mark) Uses speed"),
    page(2, "2", "Question 2 (4 marks)", "2(a) Names", "2(b) Explains"),
    page(3, "3(a) Thinking distance", "3(b)(i) Braking distance"),
  ];

  it("finds the first line that starts with the question's label", () => {
    expect(findScheme(pdf, "1", null)).toEqual({ page: 1, y: 0.3, label: "1" });
    expect(findScheme(pdf, "2(b)", null)).toEqual({ page: 2, y: 0.4, label: "2(b)" });
    expect(findScheme(pdf, "3(b)(i)", null)).toEqual({ page: 3, y: 0.2, label: "3(b)(i)" });
  });

  it("skips a line that is only a mark", () => {
    expect(findScheme(pdf, "2", null)?.y).toBe(0.2);
  });

  it("falls back to the question when a part is not found", () => {
    expect(findScheme(pdf, "2(d)", null)).toEqual({ page: 2, y: 0.2, label: "2" });
    expect(findScheme(pdf, "3(c)(ii)", null)).toEqual({ page: 3, y: 0.1, label: "3" });
  });

  it("keeps to the page given, and finds the line on it", () => {
    expect(findScheme(pdf, "2(b)", 2)).toEqual({ page: 2, y: 0.4, label: "2(b)" });
    expect(findScheme(pdf, "1", 3)).toBeNull();
  });

  it("finds nothing in a PDF without text", () => {
    expect(findScheme([page(1), page(2)], "1", null)).toBeNull();
  });
});

describe("linesOf", () => {
  it("joins the items of a row left to right, rows top to bottom, y from the top", () => {
    const item = (str: string, x: number, y: number) => ({ str, transform: [1, 0, 0, 1, x, y] });
    const lines = linesOf([item("(b)", 80, 700), item("2", 56, 701), item("Explains", 120, 700), item("1", 56, 750), item(" ", 56, 100)], 800);
    expect(lines.map((l) => l.text)).toEqual(["1", "2 (b) Explains"]);
    expect(lines[0].y).toBeCloseTo(0.0625);
    expect(lines[1].y).toBeCloseTo(0.125);
  });
});
