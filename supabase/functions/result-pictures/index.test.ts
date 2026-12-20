import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppRole } from "../_shared/auth.ts";
import { requireCaller } from "../_shared/auth.ts";
import { handle } from "../_shared/errors.ts";
import { createTestUser, deleteUsers, service, type TestUser } from "../_shared/test_helpers.ts";
import { type Deps, LINK_SECONDS, makeHandler, MAX_PAGES, ROLES } from "./handler.ts";

// The handler with the database and storage clients stubbed: what result_picture_paths answers is set per test, and
// every rpc and signing call is recorded. The SQL itself is tested in supabase/tests/067_results_family.test.sql. The
// role check is the real one (requireCaller) against users of the local stack.

const BOOKING = "11111111-1111-4111-8111-111111111111";
const P1 = "22222222-2222-4222-8222-222222222221";
const P2 = "22222222-2222-4222-8222-222222222222";
const P3 = "22222222-2222-4222-8222-222222222223";
const PATH1 = "exam/upload/1-1/0-marking.jpg";
const PATH2 = "exam/upload/1-1/1-marking.jpg";
const TOKEN = "a-secret-token";

type Rpc = { name: string; args: Record<string, unknown> };
type Sign = { bucket: string; path: string; seconds: number };

function stubs(answer: unknown, opts: { rpcError?: boolean; caller?: Deps["requireCaller"] } = {}) {
  const rpcs: Rpc[] = [];
  const signs: Sign[] = [];
  const db = {
    rpc: (name: string, args: Record<string, unknown>) => {
      rpcs.push({ name, args });
      return Promise.resolve(opts.rpcError ? { data: null, error: { code: "PGRST301" } } : { data: answer, error: null });
    },
  } as unknown as SupabaseClient;
  const svc = {
    storage: {
      from: (bucket: string) => ({
        createSignedUrl: (path: string, seconds: number) => {
          signs.push({ bucket, path, seconds });
          return Promise.resolve({ data: { signedUrl: `http://kong:8000/storage/v1/object/sign/${bucket}/${path}?token=t-${signs.length}` }, error: null });
        },
      }),
    },
  } as unknown as SupabaseClient;
  const deps: Deps = {
    requireCaller: opts.caller ?? (() => Promise.resolve({ id: "33333333-3333-4333-8333-333333333333", role: "parent" })),
    callerClient: () => db,
    serviceClient: () => svc,
  };
  return { deps, rpcs, signs };
}

const post = (body: unknown, token: string | null = TOKEN) =>
  new Request("http://x.test/result-pictures", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

/** Runs fn with console.log, console.warn and console.error captured. */
async function logged<T>(fn: () => Promise<T>): Promise<{ result: T; lines: string[] }> {
  const lines: string[] = [];
  const l = console.log, w = console.warn, e = console.error;
  console.log = (...a: unknown[]) => void lines.push(a.join(" "));
  console.warn = (...a: unknown[]) => void lines.push(a.join(" "));
  console.error = (...a: unknown[]) => void lines.push(a.join(" "));
  try {
    return { result: await fn(), lines };
  } finally {
    console.log = l;
    console.warn = w;
    console.error = e;
  }
}

/** No log line holds the booking, a page, a path or the token. */
function assertNoPersonalData(lines: string[]) {
  for (const line of lines) {
    for (const secret of [BOOKING, P1, P2, P3, PATH1, PATH2, TOKEN]) {
      assert(!line.includes(secret), `a log line names ${secret}: ${line}`);
    }
  }
}

Deno.test("signs_only_what_sql_allows", async () => {
  // Asked for three pages (and sent paths of its own), the database allows two: only those are signed, in its order.
  const s = stubs([{ page_id: P2, path: PATH2 }, { page_id: P1, path: PATH1 }]);
  const { result: res, lines } = await logged(() =>
    handle(makeHandler(s.deps))(post({
      booking_id: BOOKING,
      page_ids: [P1, P2, P3],
      path: "exam/upload/1-1/0-full.jpg",
      paths: ["other/script/0-marking.jpg"],
    }))
  );
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(s.rpcs, [{ name: "result_picture_paths", args: { p_booking: BOOKING, p_pages: [P1, P2, P3] } }]);
  assertEquals(s.signs.map((x) => [x.bucket, x.path]), [["script-pages", PATH2], ["script-pages", PATH1]]);
  assertEquals(body.ok, true);
  assertEquals(body.urls.map((u: { page_id: string }) => u.page_id), [P2, P1]);
  assert(body.urls[0].url.includes(PATH2) && body.urls[1].url.includes(PATH1), "each link is the one signed for its page");
  assertEquals(Object.keys(body).sort(), ["expires_in", "ok", "urls"]);
  assertEquals(res.headers.get("access-control-allow-origin"), "*");
  assertNoPersonalData(lines);

  // Nothing allowed (not the caller's, not published, not their script's pages): 404, nothing signed.
  for (const nothing of [[], null]) {
    const n = stubs(nothing);
    const { result: r, lines: l } = await logged(() => handle(makeHandler(n.deps))(post({ booking_id: BOOKING, page_ids: [P1] })));
    assertEquals([r.status, await r.json()], [404, { ok: false, code: "not_found" }]);
    assertEquals(n.signs, []);
    assertNoPersonalData(l);
  }

  // An answer that names a page not asked for, or a row with no path, is not signed at all.
  for (const odd of [[{ page_id: P3, path: PATH1 }], [{ page_id: P1, path: "" }], [{ page_id: P1 }], { paths: [] }]) {
    const o = stubs(odd);
    const { result: r, lines: l } = await logged(() => handle(makeHandler(o.deps))(post({ booking_id: BOOKING, page_ids: [P1] })));
    assertEquals([r.status, (await r.json()).code], [500, "internal"]);
    assertEquals(o.signs, []);
    assertNoPersonalData(l);
  }

  // A database error is a 500, unsigned, logged by its code only.
  const e = stubs(null, { rpcError: true });
  const { result: r, lines: l } = await logged(() => handle(makeHandler(e.deps))(post({ booking_id: BOOKING, page_ids: [P1] })));
  assertEquals([r.status, (await r.json()).code], [500, "internal"]);
  assertEquals(e.signs, []);
  assertEquals(l, ["[result-pictures] paths failed code=PGRST301"]);
});

async function withUsers(specs: { role: AppRole; status: string }[], fn: (users: TestUser[]) => Promise<void>) {
  const svc = service();
  const users: TestUser[] = [];
  try {
    for (const spec of specs) users.push(await createTestUser(svc, spec));
    await fn(users);
  } finally {
    await deleteUsers(svc, users);
  }
}

Deno.test("refuses_correctors_and_bad_bodies", async () => {
  assertEquals([...ROLES].sort(), ["admin", "owner", "parent", "student", "teacher", "tutor"]);
  assertEquals(MAX_PAGES, 40);
  // The real caller check, as the served function runs it: correctors, and a suspended or pending account, are refused
  // before the database is asked; an active student, parent, teacher, tutor, admin and owner get through.
  await withUsers([
    { role: "corrector", status: "active" },
    { role: "parent", status: "suspended" },
    { role: "student", status: "pending" },
    { role: "teacher", status: "suspended" },
    { role: "student", status: "active" },
    { role: "parent", status: "active" },
    { role: "teacher", status: "active" },
    { role: "tutor", status: "active" },
    { role: "admin", status: "active" },
    { role: "owner", status: "active" },
  ], async (users) => {
    const s = stubs([{ page_id: P1, path: PATH1 }], { caller: requireCaller });
    const statuses: number[] = [];
    for (const u of users) {
      const res = await handle(makeHandler(s.deps))(post({ booking_id: BOOKING, page_ids: [P1] }, u.token));
      const body = await res.json();
      statuses.push(res.status);
      if (res.status === 403) assertEquals(body, { ok: false, code: "forbidden" });
    }
    assertEquals(statuses, [403, 403, 403, 403, 200, 200, 200, 200, 200, 200]);
    assertEquals(s.rpcs.length, 6);
    assertEquals(s.signs.length, 6);
  });

  // No token: 401 before any client is made. A preflight is answered; any other method is refused.
  const never = (): SupabaseClient => {
    throw new Error("must not be called");
  };
  const real: Deps = { requireCaller, callerClient: never, serviceClient: never };
  const anon = await handle(makeHandler(real))(post({ booking_id: BOOKING, page_ids: [P1] }, null));
  assertEquals([anon.status, await anon.json()], [401, { ok: false, code: "unauthenticated" }]);
  assertEquals((await handle(makeHandler(real))(new Request("http://x.test/result-pictures", { method: "OPTIONS" }))).status, 204);
  const get = await handle(makeHandler(real))(new Request("http://x.test/result-pictures", { method: "GET" }));
  assertEquals([get.status, (await get.json()).code], [405, "invalid_input"]);

  // A body that is not JSON, or names no booking, no page, too many pages, or something that is not an id, is refused
  // before the database is asked.
  const s = stubs([{ page_id: P1, path: PATH1 }]);
  for (const bad of [
    "not json",
    {},
    { page_ids: [P1] },
    { booking_id: BOOKING },
    { booking_id: BOOKING, page_ids: [] },
    { booking_id: BOOKING, page_ids: Array(41).fill(P1) },
    { booking_id: BOOKING, page_ids: [PATH1] },
    { booking_id: BOOKING, page_ids: P1 },
    { booking_id: BOOKING, page_ids: [P1, null] },
    { booking_id: "nope", page_ids: [P1] },
    { booking_id: 7, page_ids: [P1] },
    [BOOKING, P1],
  ]) {
    const r = await handle(makeHandler(s.deps))(post(bad));
    assertEquals([r.status, (await r.json()).code], [400, "invalid_input"], JSON.stringify(bad));
  }
  assertEquals(s.rpcs, []);
  assertEquals(s.signs, []);
  // 40 pages is the most one request may ask for.
  const forty = await handle(makeHandler(s.deps))(post({ booking_id: BOOKING, page_ids: Array(40).fill(P1) }));
  assertEquals(forty.status, 200);
  await forty.body?.cancel();
});

Deno.test("links_last_120_seconds", async () => {
  const s = stubs([{ page_id: P1, path: PATH1 }, { page_id: P2, path: PATH2 }]);
  const res = await handle(makeHandler(s.deps))(post({ booking_id: BOOKING, page_ids: [P1, P2] }));
  assertEquals(LINK_SECONDS, 120);
  assertEquals(s.signs.map((x) => x.seconds), [120, 120]);
  assertEquals((await res.json()).expires_in, 120);
});

Deno.test("staff_roles_ask_the_staff_paths", async () => {
  // Students and parents ask result_picture_paths (as before); teachers, tutors, admins and the owner ask
  // staff_result_picture_paths. The same arguments go either way, and the signing is the same.
  const expected: [AppRole, string][] = [
    ["student", "result_picture_paths"],
    ["parent", "result_picture_paths"],
    ["teacher", "staff_result_picture_paths"],
    ["tutor", "staff_result_picture_paths"],
    ["admin", "staff_result_picture_paths"],
    ["owner", "staff_result_picture_paths"],
  ];
  for (const [role, fn] of expected) {
    const s = stubs([{ page_id: P1, path: PATH1 }], { caller: () => Promise.resolve({ id: "33333333-3333-4333-8333-333333333333", role }) });
    const res = await handle(makeHandler(s.deps))(post({ booking_id: BOOKING, page_ids: [P1] }));
    assertEquals(res.status, 200, role);
    assertEquals(s.rpcs, [{ name: fn, args: { p_booking: BOOKING, p_pages: [P1] } }], role);
    assertEquals(s.signs.map((x) => x.path), [PATH1], role);
    await res.body?.cancel();
  }
});
