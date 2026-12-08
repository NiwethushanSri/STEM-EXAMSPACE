"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { FOCUS } from "@/components/marking/ToolBar";
import { clampSchemePage } from "@/lib/marking-screen";
import { findScheme, linesOf, type SchemePageText } from "@/lib/scheme-find";
import { createClient } from "@/lib/supabase/client";

type PdfPage = {
  getViewport: (o: { scale: number }) => { width: number; height: number };
  render: (o: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }) => { promise: Promise<void>; cancel: () => void };
  getTextContent: () => Promise<{ items: unknown[] }>;
};
type PdfDoc = { numPages: number; getPage: (n: number) => Promise<PdfPage>; destroy: () => Promise<void> };

/** The most pages whose text is read to find a question. */
const TEXT_PAGES_MAX = 80;

const BUTTON = `inline-flex min-h-11 min-w-11 items-center justify-center rounded border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`;

/** The id of the Scheme button, which gets focus back when the panel closes. */
export const SCHEME_BUTTON_ID = "marking-scheme-button";

/**
 * The mark scheme PDF in a panel that slides in from the right, beside the mark panel, so the script stays in view.
 * It opens at the current question: the PDF's text is searched for the question's printed label (findScheme), and the
 * panel turns to that page and scrolls to that line, marked in the margin. A page the admin set for the question keeps
 * the search to that page. When the question is not found (a scanned scheme has no text), it opens at the page set, or
 * page 1. It follows the question as the marker moves on; the marker can still turn pages. The PDF is read once (through a signed link) and kept while the screen is open, so
 * closing and opening again is instant. Not modal: marking goes on while it is open. Escape closes it.
 */
export function SchemeDrawer({
  path,
  open,
  questionLabel,
  schemePage,
  linkSeconds,
  onClose,
  onOpenInTab,
}: {
  path: string;
  open: boolean;
  /** The current question, as printed ("2(b)"); null when the piece has none. */
  questionLabel: string | null;
  /** The current question's scheme page; null opens at page 1. */
  schemePage: number | null;
  linkSeconds: number;
  onClose: () => void;
  /** Opens the whole PDF in a new tab instead. */
  onOpenInTab: () => void;
}) {
  const headingId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // A page the marker turned to, for the question and target it was turned from; otherwise the question's page.
  const [manual, setManual] = useState<{ key: string; page: number } | null>(null);
  const [width, setWidth] = useState(0);
  // The page and width last drawn, so "drawn" follows the page shown without being reset by hand.
  const [drawn, setDrawn] = useState<string | null>(null);
  const [textsOf, setTextsOf] = useState<{ doc: PdfDoc; texts: SchemePageText[] } | null>(null);
  const [shownHeight, setShownHeight] = useState(0);
  const loaded = !!doc;

  // The PDF is read the first time the panel opens (and again on Try again).
  const wanted = open || loaded || attempt > 0;
  useEffect(() => {
    if (!wanted || doc) return;
    let cancelled = false;
    let got: PdfDoc | null = null;
    (async () => {
      try {
        const { data, error } = await createClient().storage.from("mark-schemes").createSignedUrl(path, linkSeconds);
        if (error || !data?.signedUrl) throw new Error("unsigned");
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.mjs";
        got = (await pdfjs.getDocument({ url: data.signedUrl }).promise) as unknown as PdfDoc;
        if (cancelled) {
          void got.destroy();
          return;
        }
        setDoc(got);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // `doc` is left out: once read, the PDF is kept.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, path, attempt, linkSeconds]);

  useEffect(() => () => void doc?.destroy(), [doc]);

  // The PDF's text, page by page, to find the questions in.
  useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    (async () => {
      const out: SchemePageText[] = [];
      for (let n = 1; n <= Math.min(doc.numPages, TEXT_PAGES_MAX); n++) {
        try {
          const p = await doc.getPage(n);
          const content = await p.getTextContent();
          const items = content.items.flatMap((it) => {
            const o = it as { str?: unknown; transform?: unknown };
            return typeof o.str === "string" && Array.isArray(o.transform) ? [{ str: o.str, transform: o.transform as number[] }] : [];
          });
          out.push({ page: n, lines: linesOf(items, p.getViewport({ scale: 1 }).height) });
        } catch {
          out.push({ page: n, lines: [] });
        }
        if (cancelled) return;
      }
      if (!cancelled) setTextsOf({ doc, texts: out });
    })();
    return () => {
      cancelled = true;
    };
  }, [doc]);

  // Where the current question is: found in the text, else the page set for it, else page 1.
  const texts = doc && textsOf?.doc === doc ? textsOf.texts : null;
  const pageCount = doc?.numPages ?? 0;
  const spot = useMemo(
    () => (texts && questionLabel ? findScheme(texts, questionLabel, schemePage !== null && schemePage <= pageCount ? schemePage : null) : null),
    [texts, questionLabel, schemePage, pageCount],
  );
  const target = spot?.page ?? clampSchemePage(schemePage, pageCount);
  const followKey = `${questionLabel ?? ""}|${target}`;
  const page = manual?.key === followKey ? manual.page : target;
  const turnTo = (n: number) => setManual({ key: followKey, page: n });

  // Focus moves into the panel as it opens.
  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);

  // The page fills the panel's width.
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(0, box.clientWidth - 24)));
    ro.observe(box);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!doc || !open || width <= 0 || !canvasRef.current) return;
    let task: { promise: Promise<void>; cancel: () => void } | null = null;
    let cancelled = false;
    const key = `${page}|${width}`;
    (async () => {
      const p = await doc.getPage(page);
      const canvas = canvasRef.current;
      if (cancelled || !canvas) return;
      const natural = p.getViewport({ scale: 1 });
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const viewport = p.getViewport({ scale: (width / natural.width) * dpr });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;
      setShownHeight(Math.floor(viewport.height / dpr));
      const context = canvas.getContext("2d");
      if (!context) return;
      task = p.render({ canvasContext: context, viewport });
      await task.promise.then(() => !cancelled && setDrawn(key)).catch(() => undefined);
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, page, width, open]);

  const rendered = drawn === `${page}|${width}`;
  // Scrolls to the question's line once its page is drawn (a little above it, so its heading shows).
  const mark = spot && spot.page === page && rendered && shownHeight > 0 ? spot.y * shownHeight : null;
  useEffect(() => {
    const box = boxRef.current;
    if (!box || !open || !rendered) return;
    box.scrollTop = mark === null ? 0 : Math.max(0, mark - 48);
  }, [mark, open, rendered, page]);

  const pastEnd = schemePage !== null && pageCount > 0 && schemePage > pageCount;

  return (
    <section
      aria-labelledby={headingId}
      aria-hidden={!open}
      inert={!open}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
      className={`absolute bottom-0 top-0 z-30 flex w-[min(34rem,calc(100%-300px))] flex-col border-l border-slate-300 bg-white shadow-2xl motion-safe:transition-transform motion-safe:duration-200 right-[300px] min-[1200px]:right-[340px] min-[1200px]:w-[min(34rem,calc(100%-340px-15rem))] ${
        open ? "translate-x-0" : "pointer-events-none invisible translate-x-[calc(100%+340px)]"
      }`}
    >
      <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2">
        <h2 id={headingId} className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">
          Mark scheme{questionLabel ? ` · Question ${questionLabel}` : ""}
        </h2>
        <button ref={closeRef} type="button" onClick={onClose} className={BUTTON}>
          Close
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-2 text-sm">
        <button type="button" aria-label="Previous page of the mark scheme" disabled={!doc || page <= 1} onClick={() => turnTo(page - 1)} className={BUTTON}>
          ‹
        </button>
        <span className="min-w-28 text-center tabular-nums text-slate-700" aria-live="polite">
          {doc ? `Page ${page} of ${pageCount}` : ""}
        </span>
        <button type="button" aria-label="Next page of the mark scheme" disabled={!doc || page >= pageCount} onClick={() => turnTo(page + 1)} className={BUTTON}>
          ›
        </button>
        {doc && page !== target && (
          <button type="button" onClick={() => setManual(null)} className={BUTTON}>
            Back to this question
          </button>
        )}
        <button type="button" onClick={onOpenInTab} className={`${BUTTON} ml-auto text-blue-800`}>
          Open in a new tab
        </button>
      </div>

      {pastEnd && (
        <p className="border-b border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          This question is set to page {schemePage}, but the PDF has {pageCount} {pageCount === 1 ? "page" : "pages"}. Showing the last page.
        </p>
      )}
      {doc && texts && questionLabel && !spot && (
        <p className="border-b border-slate-200 px-3 py-2 text-sm text-slate-600">
          Question {questionLabel} was not found in the PDF&apos;s text, so it opens at page {clampSchemePage(schemePage, pageCount)}.
          {schemePage === null ? " An admin can set its page under Questions and mark scheme." : ""}
        </p>
      )}

      <div ref={boxRef} className="min-h-0 flex-1 overflow-auto bg-slate-100 p-3">
        {failed ? (
          <div role="alert" className="space-y-2 text-sm text-amber-900">
            <p>The mark scheme could not be shown.</p>
            <button
              type="button"
              onClick={() => {
                setDoc(null);
                setFailed(false);
                setAttempt((n) => n + 1);
              }}
              className={BUTTON}
            >
              Try again
            </button>
          </div>
        ) : (
          <>
            {!rendered && <p className="text-sm text-slate-600">Loading the mark scheme…</p>}
            <div className="relative">
              <canvas ref={canvasRef} aria-label={`Mark scheme, page ${page}`} role="img" className={`block bg-white shadow ${rendered ? "" : "h-0"}`} />
              {mark !== null && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -left-2 w-1.5 rounded bg-blue-600"
                  style={{ top: Math.max(0, mark - 14), height: 28 }}
                />
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
