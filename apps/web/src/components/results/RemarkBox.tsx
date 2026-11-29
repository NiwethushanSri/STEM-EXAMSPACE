"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { remarkLastDay } from "@stem/shared";
import { askForRemark, cancelRemark, type RemarkActionResult } from "@/app/account/results/[bookingId]/actions";
import { formatMoney } from "@/lib/money";
import { remarkText, type FamilyRemark } from "@/lib/remarks";

const BUTTON =
  "inline-flex min-h-11 items-center justify-center rounded border px-4 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700 disabled:opacity-60";
const PRIMARY = `${BUTTON} border-blue-700 bg-blue-700 text-white hover:bg-blue-800`;
const QUIET = `${BUTTON} border-slate-300 bg-white text-blue-800 hover:bg-slate-50`;

/** A family's re-mark: its sentence, "Ask for a re-mark" (the fee, the closing date, an optional reason and a confirm
 * step) while one may be asked for, and "Cancel the request" while the request waits for payment. After each answer the
 * page is read again, so the sentence is the database's. */
export function RemarkBox({ bookingId, remark }: { bookingId: string; remark: FamilyRemark }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<RemarkActionResult>, after?: () => void) {
    setBusy(true);
    setError(null);
    const res = await fn().catch((): RemarkActionResult => ({ ok: false, message: "Something went wrong. Please try again." }));
    setBusy(false);
    if (res.ok) after?.();
    else setError(res.message);
    router.refresh();
  }

  return (
    <section aria-label="Re-mark" data-testid="remark-box" className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="font-semibold">Re-mark</h2>
      <p data-testid="remark-text" className="text-sm text-slate-800">
        {remarkText(remark)}
      </p>

      {remark.canRequest && !asking && (
        <button type="button" className={PRIMARY} onClick={() => setAsking(true)}>
          Ask for a re-mark
        </button>
      )}

      {remark.canRequest && asking && (
        <div className="space-y-3">
          <p className="text-sm text-slate-700">
            The fee is {formatMoney(remark.feePence ?? 0)}. You can ask until {remarkLastDay(remark.closesAt) ?? "the closing date"}. Another marker will mark the
            script again, and the new mark stands, whether it is higher or lower.
          </p>
          <label className="block text-sm">
            <span className="font-medium text-slate-700">Why do you want a re-mark? (optional)</span>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              maxLength={500}
              className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm"
            />
            <span className="text-xs text-slate-500">Up to 500 characters. The markers do not see this.</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              className={PRIMARY}
              onClick={() =>
                void run(
                  () => askForRemark(bookingId, reason),
                  () => {
                    setAsking(false);
                    setReason("");
                  },
                )
              }
            >
              Confirm the request
            </button>
            <button type="button" disabled={busy} className={QUIET} onClick={() => setAsking(false)}>
              Not now
            </button>
          </div>
        </div>
      )}

      {remark.state === "requested" && remark.requestId && (
        <button type="button" disabled={busy} className={QUIET} onClick={() => void run(() => cancelRemark(bookingId, remark.requestId!))}>
          Cancel the request
        </button>
      )}

      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}
