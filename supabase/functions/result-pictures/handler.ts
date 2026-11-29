// Signs the links to the pictures of an annotated script (Phase 4A Task 6; staff added in Phase 4B Task 7). The database
// decides, as the caller, which pictures they may see and gives their paths: for a student or a parent
// result_picture_paths (migration 20261126000004: only the booking's student or a parent linked to them), for a teacher,
// tutor, admin or owner staff_result_picture_paths (migration 20261129000004: only the students and subjects they may
// see); in both only while the results are published, and only the script's own pages that have a marking picture. This
// function signs exactly those paths, for 120 seconds, with the service role. Nobody holds a path or can make a link
// themselves: no storage policy lets them read script-pages. Correctors are refused.
//
// POST {booking_id, page_ids} (1 to 40 page ids) with the caller's token (a student, parent, teacher, tutor, admin or
// owner, account active):
//   200 {ok: true, expires_in: 120, urls: [{page_id, url}]} for the pages allowed, in page order
//   400 {ok: false, code: invalid_input}; 401 no token; 403 {ok: false, code: forbidden} for any other role or an
//   account that is not active; 404 {ok: false, code: not_found} when none of the pages is allowed (whatever the
//   reason: the database answers the same for a booking that is not the caller's); 500 {ok: false, code: internal}.
// Nothing else in the body is read: a path sent with the request is never signed.
// Logs hold codes only: never a booking, a page, a path, a name or a token.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppRole } from "../_shared/auth.ts";
import { HttpError, jsonResponse } from "../_shared/errors.ts";

export const BUCKET = "script-pages";
/** How long a link lasts (seconds). */
export const LINK_SECONDS = 120;
/** The most pages one request may ask for. */
export const MAX_PAGES = 40;
/** Who may ask: the families and the staff who read results. The database checks that the booking is theirs to see. */
export const ROLES: AppRole[] = ["student", "parent", "teacher", "tutor", "admin", "owner"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Deps {
  requireCaller: (req: Request, allowed: AppRole[]) => Promise<{ id: string; role: AppRole }>;
  /** Runs the database call as the signed-in caller. */
  callerClient: (req: Request) => SupabaseClient;
  /** Signs the links (the service role). */
  serviceClient: () => SupabaseClient;
}

const refuse = (code: string, status: number) => jsonResponse({ ok: false, code }, status);

/** The rows the paths function gave, or null when its answer makes no sense (a row with no path, or a page not asked). */
function pathsOf(data: unknown, asked: Set<string>): { page_id: string; path: string }[] | null {
  if (!Array.isArray(data)) return null;
  const out: { page_id: string; path: string }[] = [];
  for (const row of data) {
    const pageId = (row as { page_id?: unknown })?.page_id;
    const path = (row as { path?: unknown })?.path;
    if (typeof pageId !== "string" || !asked.has(pageId.toLowerCase()) || typeof path !== "string" || path === "") return null;
    out.push({ page_id: pageId, path });
  }
  return out;
}

export function makeHandler(deps: Deps): (req: Request) => Promise<Response> {
  return async (req) => {
    if (req.method !== "POST") return refuse("invalid_input", 405);
    let caller: { id: string; role: AppRole };
    try {
      caller = await deps.requireCaller(req, ROLES);
    } catch (e) {
      if (e instanceof HttpError) return refuse(e.code, e.status);
      throw e;
    }

    let body: { booking_id?: unknown; page_ids?: unknown };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return refuse("invalid_input", 400);
    }
    const bookingId = body?.booking_id;
    const pageIds = body?.page_ids;
    if (
      typeof bookingId !== "string" || !UUID.test(bookingId) || !Array.isArray(pageIds) || pageIds.length < 1 ||
      pageIds.length > MAX_PAGES || !pageIds.every((p) => typeof p === "string" && UUID.test(p))
    ) {
      return refuse("invalid_input", 400);
    }

    const rpc = caller.role === "student" || caller.role === "parent" ? "result_picture_paths" : "staff_result_picture_paths";
    const { data, error } = await deps.callerClient(req).rpc(rpc, { p_booking: bookingId, p_pages: pageIds });
    if (error) {
      console.error(`[result-pictures] paths failed code=${error.code ?? "unknown"}`);
      return refuse("internal", 500);
    }
    const paths = data === null ? [] : pathsOf(data, new Set(pageIds.map((p: string) => p.toLowerCase())));
    if (!paths) {
      console.error("[result-pictures] paths answer unreadable");
      return refuse("internal", 500);
    }
    if (paths.length === 0) {
      console.log("[result-pictures] refused code=not_found");
      return refuse("not_found", 404);
    }

    const storage = deps.serviceClient().storage.from(BUCKET);
    const signed = await Promise.all(paths.map((p) => storage.createSignedUrl(p.path, LINK_SECONDS)));
    const urls: { page_id: string; url: string }[] = [];
    for (const [i, s] of signed.entries()) {
      if (s.error || !s.data?.signedUrl) {
        console.error(`[result-pictures] signing failed: ${s.error?.name ?? "no link"}`);
        return refuse("internal", 500);
      }
      urls.push({ page_id: paths[i].page_id, url: s.data.signedUrl });
    }
    return jsonResponse({ ok: true, expires_in: LINK_SECONDS, urls });
  };
}
