"use client";

import { useState } from "react";
import { saveBlob } from "@/lib/download";
import type { ProgressData } from "@/lib/progress-data";
import { buildProgressReport, progressReportFileName } from "@/lib/progress-report-pdf";

/** Makes the chosen child's progress report in the browser from the data the dashboard already has, and hands it over to
 * save, as the results statement does. */
export function ReportButton({ data }: { data: ProgressData }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);
  return (
    <div>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setProblem(false);
          try {
            const now = new Date();
            const bytes = await buildProgressReport({ data, now });
            saveBlob(new Blob([bytes as BlobPart], { type: "application/pdf" }), progressReportFileName(data.student, now));
          } catch {
            setProblem(true);
          } finally {
            setBusy(false);
          }
        }}
        className="inline-flex min-h-11 items-center justify-center rounded border border-slate-300 bg-white px-4 text-sm font-medium text-blue-800 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700 disabled:opacity-60"
      >
        Download progress report
      </button>
      {problem && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          The progress report could not be made. Please try again.
        </p>
      )}
    </div>
  );
}
