import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ functions: { invoke } }) }));

import { fetchResultPictures } from "./result-pictures";

const BOOKING = "11111111-1111-4111-8111-111111111111";
const SITE = "http://127.0.0.1:54321";
const id = (i: number) => `22222222-2222-4222-8222-${String(i).padStart(12, "0")}`;
const signed = (path: string) => `http://kong:8000/storage/v1/object/sign/script-pages/${path}?token=abc.def`;

beforeEach(() => {
  invoke.mockReset();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SITE);
});

describe("fetchResultPictures", () => {
  it("fetch_result_pictures_asks_in_batches_of_40", async () => {
    invoke.mockImplementation(async (_name: string, o: { body: { page_ids: string[] } }) => ({
      data: { ok: true, urls: o.body.page_ids.map((p) => ({ page_id: p, url: signed(`${p}.jpg`) })) },
      error: null,
    }));
    const pages = Array.from({ length: 85 }, (_, i) => id(i));
    const r = await fetchResultPictures(BOOKING, pages);
    expect(invoke.mock.calls.map((c) => [c[0], c[1].body.booking_id, c[1].body.page_ids.length])).toEqual([
      ["result-pictures", BOOKING, 40],
      ["result-pictures", BOOKING, 40],
      ["result-pictures", BOOKING, 5],
    ]);
    // Every page is asked for once, in order.
    expect(invoke.mock.calls.flatMap((c) => c[1].body.page_ids)).toEqual(pages);
    expect(r.ok && Object.keys(r.urls)).toHaveLength(85);
    expect(r.ok && r.urls[id(3)]).toBe(`${SITE}/storage/v1/object/sign/script-pages/${id(3)}.jpg?token=abc.def`);
  });

  it("asks nothing for no pages", async () => {
    expect(await fetchResultPictures(BOOKING, [])).toEqual({ ok: true, urls: {} });
    expect(invoke).not.toHaveBeenCalled();
  });

  it("stops at the first refusal and gives its code and status", async () => {
    invoke.mockResolvedValueOnce({ data: { ok: true, urls: [] }, error: null });
    invoke.mockResolvedValueOnce({ data: null, error: { name: "FunctionsHttpError", context: new Response(JSON.stringify({ ok: false, code: "not_found" }), { status: 404 }) } });
    const r = await fetchResultPictures(BOOKING, Array.from({ length: 90 }, (_, i) => id(i)));
    expect(r).toEqual({ ok: false, code: "not_found", status: 404 });
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("never throws", async () => {
    invoke.mockRejectedValue(new Error("offline"));
    expect(await fetchResultPictures(BOOKING, [id(1)])).toEqual({ ok: false, code: "internal", status: null });
    invoke.mockResolvedValue({ data: { ok: true }, error: null });
    expect(await fetchResultPictures(BOOKING, [id(1)])).toEqual({ ok: false, code: "internal", status: null });
  });
});
