"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Card } from "@/components/AppShell";
import { setRemarkFee } from "@/app/admin/results/remarks/actions";
import { penceToInput, poundsToPence } from "@/lib/money";

const PRIMARY = "rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50";
const MAX_PENCE = 100000;

/** The exam's re-mark fee, in pounds. Blank closes re-marks; 0 makes a request paid at once. An optional reason (3 to 300
 * characters) goes into the audit log. Beside it, the link to this exam's requests. */
export function RemarkFeeBox({ examId, feePence }: { examId: string; feePence: number | null }) {
  const router = useRouter();
  const [fee, setFee] = useState(feePence === null ? "" : penceToInput(feePence));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setNotice(null);
    const text = fee.trim();
    const pence = text === "" ? null : poundsToPence(text);
    if (text !== "" && (pence === null || pence > MAX_PENCE)) {
      setError("Give the fee in pounds, from 0 to 1,000.");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await setRemarkFee(examId, pence, reason).catch(() => ({ ok: false as const, message: "Something went wrong. Please try again." }));
    setBusy(false);
    if (res.ok) {
      setNotice(res.message);
      setReason("");
    } else setError(res.message);
    router.refresh();
  }

  return (
    <Card title="Re-marks">
      <p className="text-sm text-slate-600">
        Families can ask for a re-mark for 14 days after the results are first published, once a fee is set. Leave the fee blank to close re-marks. A fee of £0 makes
        a request paid at once.
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="block text-sm">
          <span className="font-medium text-slate-700">Fee in pounds</span>
          <input
            value={fee}
            onChange={(e) => setFee(e.target.value)}
            inputMode="decimal"
            className="mt-1 block w-32 rounded border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <label className="block text-sm">
          <span className="font-medium text-slate-700">Reason (optional)</span>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={300}
            className="mt-1 block w-64 rounded border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <button type="button" disabled={busy} onClick={() => void save()} className={PRIMARY}>
          Save the fee
        </button>
      </div>
      <div aria-live="polite" className="mt-2">
        {notice && (
          <p role="status" className="text-sm text-green-800">
            {notice}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
      </div>
      <p className="mt-3 text-sm">
        <Link href={`/admin/results/remarks?exam=${examId}`} className="text-blue-700 underline">
          Re-mark requests for this exam
        </Link>
      </p>
    </Card>
  );
}
