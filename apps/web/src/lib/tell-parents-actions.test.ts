import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/staff-gate", () => ({ requireStaff: vi.fn(async () => ({})) }));

const rpc = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));

import { tellParentsAction, tellParentsPreviewAction } from "@/app/admin/series/actions";

const SERIES = "11111111-1111-4111-8111-111111111111";
const answer = (data: unknown) => rpc.mockResolvedValueOnce({ data, error: null });

beforeEach(() => rpc.mockReset());

describe("Tell parents (Phase 4B, Task 12)", () => {
  it("reads how many children's parents the next press would email", async () => {
    answer({ ok: true, children: 12, parents: 15, already_told: 3 });
    expect(await tellParentsPreviewAction(SERIES)).toEqual({ ok: true, preview: { children: 12, parents: 15, alreadyTold: 3 } });
    expect(rpc).toHaveBeenLastCalledWith("series_tell_parents_preview", { p_series: SERIES });
  });

  it("a series that is not finished says so", async () => {
    answer({ ok: false, code: "not_finished" });
    expect(await tellParentsPreviewAction(SERIES)).toEqual({ ok: false, message: "Mark the series finished first." });
    answer({ ok: false, code: "not_finished" });
    expect(await tellParentsAction(SERIES, 2)).toEqual({ ok: false, message: "Mark the series finished first." });
  });

  it("tells the parents with the count the admin saw, and says how many were queued", async () => {
    answer({ ok: true, queued: 12 });
    expect(await tellParentsAction(SERIES, 12)).toEqual({ ok: true, message: "Queued emails to the parents of 12 children." });
    expect(rpc).toHaveBeenLastCalledWith("series_tell_parents", { p_series: SERIES, p_children: 12 });
    answer({ ok: true, queued: 1 });
    expect(await tellParentsAction(SERIES, 1)).toEqual({ ok: true, message: "Queued emails to the parents of 1 child." });
  });

  it("when the count changed, says so and brings the new count to ask again", async () => {
    answer({ ok: false, code: "count_changed" });
    answer({ ok: true, children: 13, parents: 16, already_told: 3 });
    expect(await tellParentsAction(SERIES, 12)).toEqual({
      ok: false,
      message: "The number of children changed. Check it again.",
      preview: { children: 13, parents: 16, alreadyTold: 3 },
    });
    expect(rpc).toHaveBeenLastCalledWith("series_tell_parents_preview", { p_series: SERIES });
  });

  it("refuses an id that is not one, or a count that is not a whole number from 0, before calling the database", async () => {
    for (const [id, n] of [["nope", 1], [SERIES, -1], [SERIES, 1.5], [SERIES, Number.NaN], [SERIES, "2" as unknown as number]] as [string, number][]) {
      expect((await tellParentsAction(id, n)).ok).toBe(false);
    }
    expect((await tellParentsPreviewAction("nope")).ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("an answer that is not one reads as the generic message", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "boom" } });
    expect(await tellParentsAction(SERIES, 1)).toEqual({ ok: false, message: "Something went wrong. Please try again." });
    answer({ ok: true, children: "many" });
    expect(await tellParentsPreviewAction(SERIES)).toEqual({ ok: false, message: "Something went wrong. Please try again." });
    answer({ ok: true });
    expect(await tellParentsAction(SERIES, 1)).toEqual({ ok: false, message: "Something went wrong. Please try again." });
  });
});
