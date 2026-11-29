"use client";

import { AnnotationLayer } from "@/components/marking/AnnotationLayer";
import { PagesViewer } from "@/components/marking/PagesViewer";
import { fetchResultPictures } from "@/lib/result-pictures";
import type { ScriptPage } from "@/lib/results-family";
import type { SavedAnnotation } from "@/lib/marking-model";

/**
 * The family's own annotated script, one page at a time with next and previous. A page's picture is asked for when the
 * page is shown (through result-pictures, as the signed-in family); the marks are drawn over it, read only. The notes
 * written on the page are also listed under it in words, as the drawn ones are not read out.
 */
export function ResultScript({ bookingId, pages, annotations }: { bookingId: string; pages: ScriptPage[]; annotations: SavedAnnotation[] }) {
  const overlay = (pageId: string) => <AnnotationLayer annotations={annotations.filter((a) => a.page_id === pageId)} readOnly />;
  const notes = (pageId: string) => annotations.filter((a) => a.page_id === pageId && a.kind === "text" && a.text);
  return (
    <div data-testid="result-script">
      <PagesViewer
        fetchLinks={(ids) => fetchResultPictures(bookingId, ids)}
        noPictureText="This page has no picture to show."
        pages={pages.map((p) => ({ n: p.n, page_id: p.page_id, has_picture: p.has_picture }))}
        overlay={overlay}
      />
      <PageNotes pages={pages} notes={notes} />
    </div>
  );
}

/** Every note written on the script, by page, in words. */
function PageNotes({ pages, notes }: { pages: ScriptPage[]; notes: (pageId: string) => SavedAnnotation[] }) {
  const withNotes = pages.filter((p) => notes(p.page_id).length > 0);
  if (withNotes.length === 0) return null;
  return (
    <div className="mt-4">
      <h3 className="text-sm font-semibold text-slate-900">Notes written on the script</h3>
      <ul className="mt-1 space-y-1 text-sm text-slate-800">
        {withNotes.flatMap((p) =>
          notes(p.page_id).map((a) => (
            <li key={a.id} className="whitespace-pre-wrap">
              <span className="text-slate-600">Page {p.n}: </span>
              {a.text}
            </li>
          )),
        )}
      </ul>
    </div>
  );
}
