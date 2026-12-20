import { describe, expect, it } from "vitest";
import { flakeCount, flakeSize, isSnowSeason, snowAllowedOn } from "./snowfall";

describe("isSnowSeason", () => {
  it("snows now and through the last minute of 5 January 2027", () => {
    expect(isSnowSeason(new Date("2026-12-19T12:00:00Z"))).toBe(true);
    expect(isSnowSeason(new Date("2027-01-05T23:59:59Z"))).toBe(true);
  });

  it("stops at midnight UK time when 6 January 2027 starts", () => {
    expect(isSnowSeason(new Date("2027-01-06T00:00:00Z"))).toBe(false);
    expect(isSnowSeason(new Date("2027-03-01T09:00:00Z"))).toBe(false);
  });
});

describe("snowAllowedOn", () => {
  it("snows on the public and account pages", () => {
    for (const p of ["/", "/login", "/admin/exams", "/student", "/parent/results"]) expect(snowAllowedOn(p)).toBe(true);
  });

  it("keeps the marking screens clear", () => {
    for (const p of ["/marking", "/marking/abc", "/marking/review/1", "/corrector"]) expect(snowAllowedOn(p)).toBe(false);
  });

  it("only matches whole route names", () => {
    expect(snowAllowedOn("/markingsheet")).toBe(true);
  });
});

describe("flakeCount", () => {
  it("scales with the screen and stays within limits", () => {
    expect(flakeCount(375, 812)).toBe(15);
    expect(flakeCount(1440, 900)).toBe(65);
    expect(flakeCount(3840, 2160)).toBe(70);
    expect(flakeCount(100, 100)).toBe(14);
  });
});

describe("flakeSize", () => {
  it("runs from 7 to 30 pixels, with small flakes more common than big ones", () => {
    expect(flakeSize(0)).toBe(7);
    expect(flakeSize(1)).toBe(30);
    expect(flakeSize(0.5)).toBeLessThan(18.5);
  });
});
