"use client";

import { useState } from "react";
import { saveBlob } from "@/lib/download";
import { buildResultStatement, statementFileName } from "@/lib/result-statement-pdf";
import type { MyResult } from "@/lib/results-family";

/** Makes the results statement in the browser from what the page shows and hands it over to save. */
export function StatementButton({ result }: { result: MyResult }) {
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
            const bytes = await buildResultStatement(result);
            saveBlob(new Blob([bytes as BlobPart], { type: "application/pdf" }), statementFileName(result));
          } catch {
            setProblem(true);
          } finally {
            setBusy(false);
          }
        }}
        className="inline-flex min-h-11 items-center justify-center rounded border border-slate-300 bg-white px-4 text-sm font-medium text-blue-800 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700 disabled:opacity-60"
      >
        Download results statement
      </button>
      {problem && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          The statement could not be made. Please try again.
        </p>
      )}
    </div>
  );
}
