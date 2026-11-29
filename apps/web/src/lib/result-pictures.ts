/** Signed links to the pictures of a family's own annotated script (Phase 4A, Task 7). The Edge Function result-pictures
 * asks the database, as the signed-in student or parent, which pages of the booking's script they may see now, and signs
 * those pictures for 120 seconds; the browser never holds a picture's path. Built as marking-pictures is. */
import { createClient } from "@/lib/supabase/client";
import { linksOf, PICTURE_LINK_MAX, refusalOf, type PictureLinks } from "@/lib/marking-pictures";

/** Links for any number of pages of a booking's script, by page id. The function takes at most PICTURE_LINK_MAX pages
 * a request, so more are asked for in batches, in order. Never throws; the first refusal or failure is the answer. */
export async function fetchResultPictures(bookingId: string, pageIds: string[]): Promise<PictureLinks> {
  const urls: Record<string, string> = {};
  try {
    const client = createClient();
    for (let i = 0; i < pageIds.length; i += PICTURE_LINK_MAX) {
      const { data, error } = await client.functions.invoke("result-pictures", {
        body: { booking_id: bookingId, page_ids: pageIds.slice(i, i + PICTURE_LINK_MAX) },
      });
      if (error) return await refusalOf(error);
      const batch = linksOf(data);
      if (!batch) return { ok: false, code: "internal", status: null };
      Object.assign(urls, batch);
    }
    return { ok: true, urls };
  } catch {
    return { ok: false, code: "internal", status: null };
  }
}
