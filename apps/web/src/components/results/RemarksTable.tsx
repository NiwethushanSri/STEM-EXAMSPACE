"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/AppShell";
import { ConfirmDialog } from "@/components/accounts/ConfirmDialog";
import { ReasonDialog } from "@/components/papers/ReasonDialog";
import {
  assignRemarkMarker,
  listRemarkMarkers,
  recordRemarkPayment,
  recordRemarkRefund,
  refuseRemark,
  takeBackRemark,
  type RemarkAdminResult,
} from "@/app/admin/results/remarks/actions";
import { formatLondon, formatMoney } from "@/lib/money";
import { FILTER_LABEL, REMARK_FILTERS, STATE_LABEL, matchesFilter, remarkActions, type RemarkAction, type RemarkFilter, type RemarkRow, type RemarkState } from "@/lib/remarks";

const GENERIC = "Something went wrong. Please try again.";
const QUIET = "rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50";
const TONE: Record<RemarkState, "blue" | "green" | "amber" | "red" | "slate"> = {
  requested: "amber",
  paid: "blue",
  marking: "blue",
  done: "green",
  refused: "red",
  cancelled: "slate",
};
const LABEL: Record<RemarkAction, string> = {
  pay: "Record payment",
  refuse: "Refuse",
  assign: "Assign a marker",
  take_back: "Take back",
  refund: "Record refund",
};

type Target = { action: Exclude<RemarkAction, "assign">; row: RemarkRow } | { action: "assign"; row: RemarkRow };

const who = (r: RemarkRow) => [r.name ?? "Unnamed", r.indexNumber].filter(Boolean).join(", ");

/** The marker to give a paid request to: the list comes from remark_markers when the dialog opens. */
function AssignDialog({ row, busy, error, onAssign, onCancel }: { row: RemarkRow; busy: boolean; error: string | null; onAssign: (markerId: string) => void; onCancel: () => void }) {
  const [markers, setMarkers] = useState<{ id: string; name: string }[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pick, setPick] = useState("");
  useEffect(() => {
    let live = true;
    listRemarkMarkers(row.id)
      .catch((): { ok: false; message: string } => ({ ok: false, message: GENERIC }))
      .then((res) => {
        if (!live) return;
        if (res.ok) setMarkers(res.markers);
        else setProblem(res.message);
      });
    return () => {
      live = false;
    };
  }, [row.id]);
  return (
    <ConfirmDialog title="Assign a marker" confirmLabel="Assign" tone="primary" busy={busy || !pick} onConfirm={() => pick && onAssign(pick)} onCancel={() => !busy && onCancel()}>
      <div className="space-y-3">
        <p>{who(row)}</p>
        {problem ? (
          <p role="alert" className="text-sm text-red-700">
            {problem}
          </p>
        ) : markers === null ? (
          <p className="text-sm text-slate-600">Loading the markers...</p>
        ) : markers.length === 0 ? (
          <p className="text-sm text-slate-700">No marker can re-mark this script. A marker must be approved for the subject and must not have marked it or been near it before.</p>
        ) : (
          <label className="block text-sm">
            <span className="font-medium text-slate-700">Marker</span>
            <select value={pick} onChange={(e) => setPick(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm">
              <option value="">Choose a marker</option>
              {markers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
      </div>
    </ConfirmDialog>
  );
}

/** The re-mark requests: filter by state and exam, and for each what an admin may do next. After every action the page is
 * read again. The family's own reason is shown to admins only. The server caps the list at 2,000; `more` says so. */
export function RemarksTable({ rows, more, initialExam }: { rows: RemarkRow[]; more: boolean; initialExam: string }) {
  const router = useRouter();
  const [filter, setFilter] = useState<RemarkFilter>("all");
  const [exam, setExam] = useState(initialExam);
  const [target, setTarget] = useState<Target | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const exams = [...new Map(rows.map((r) => [r.examId, r.examTitle])).entries()];
  const shown = rows.filter((r) => matchesFilter(r, filter) && (exam === "" || r.examId === exam));

  async function act(fn: () => Promise<RemarkAdminResult>) {
    setBusy(true);
    setDialogError(null);
    const res = await fn().catch((): RemarkAdminResult => ({ ok: false, message: GENERIC }));
    setBusy(false);
    if (res.ok) {
      setTarget(null);
      setError(null);
      setNotice(res.message);
    } else {
      setDialogError(res.message);
      setNotice(null);
    }
    router.refresh();
  }

  function open(t: Target) {
    setNotice(null);
    setError(null);
    setDialogError(null);
    setTarget(t);
  }

  const dialog = (() => {
    if (!target) return null;
    const { action, row } = target;
    if (action === "assign") {
      return <AssignDialog row={row} busy={busy} error={dialogError} onAssign={(m) => void act(() => assignRemarkMarker(row.id, m))} onCancel={() => setTarget(null)} />;
    }
    const hint =
      action === "pay" ? "Say how the fee was paid, for example cash or bank transfer." : action === "refund" ? "Say how the fee was paid back." : action === "refuse" ? "The family sees only that the request was refused. A paid fee is then owed back." : "The marker's work on this script is taken back and the request goes back to paid.";
    const confirm: Record<typeof action, (reason: string) => Promise<RemarkAdminResult>> = {
      pay: (n) => recordRemarkPayment(row.id, n),
      refuse: (n) => refuseRemark(row.id, n),
      take_back: (n) => takeBackRemark(row.id, n),
      refund: (n) => recordRemarkRefund(row.id, n),
    };
    return (
      <ReasonDialog title={LABEL[action]} confirmLabel={LABEL[action]} tone={action === "refuse" || action === "take_back" ? "danger" : "primary"} busy={busy} error={dialogError} onConfirm={(n) => void act(() => confirm[action](n))} onCancel={() => setTarget(null)}>
        <p>{who(row)}</p>
        <p className="text-slate-600">{hint}</p>
      </ReasonDialog>
    );
  })();

  return (
    <div className="space-y-4">
      <div aria-live="polite">
        {notice && (
          <div role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-900">
            {notice}
          </div>
        )}
        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            {error}
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-4">
        <label className="block text-sm">
          <span className="font-medium text-slate-700">State</span>
          <select value={filter} onChange={(e) => setFilter(e.target.value as RemarkFilter)} className="mt-1 block rounded border border-slate-300 px-3 py-2 text-sm">
            {REMARK_FILTERS.map((f) => (
              <option key={f} value={f}>
                {FILTER_LABEL[f]}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          <span className="font-medium text-slate-700">Exam</span>
          <select value={exam} onChange={(e) => setExam(e.target.value)} className="mt-1 block rounded border border-slate-300 px-3 py-2 text-sm">
            <option value="">All exams</option>
            {exams.map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        </label>
      </div>

      {more && <p className="text-sm text-amber-900">Only the newest 2,000 requests are shown. Filter by exam to see the others.</p>}

      {shown.length === 0 ? (
        <p className="text-sm text-slate-700">{rows.length === 0 ? "No re-mark has been asked for yet." : "No request matches these filters."}</p>
      ) : (
        <div className="relative overflow-x-auto">
          <table data-testid="remarks-table" className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="py-2 pr-4 font-medium">Candidate</th>
                <th className="py-2 pr-4 font-medium">Exam</th>
                <th className="py-2 pr-4 font-medium">Asked</th>
                <th className="py-2 pr-4 font-medium">State</th>
                <th className="py-2 pr-4 text-right font-medium">Fee</th>
                <th className="py-2 pr-4 font-medium">Their reason</th>
                <th className="py-2 pr-4 font-medium">Outcome</th>
                <th className="py-2 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const actions = remarkActions(r);
                return (
                  <tr key={r.id} data-testid="remark-row" className="border-b border-slate-100 align-top last:border-0">
                    <td className="py-2.5 pr-4 font-medium text-slate-900">{who(r)}</td>
                    <td className="py-2.5 pr-4">{r.examTitle}</td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">{formatLondon(r.requestedAt)}</td>
                    <td className="py-2.5 pr-4">
                      <Badge tone={TONE[r.state]}>{STATE_LABEL[r.state]}</Badge>
                      {r.markerName && r.state === "marking" && <span className="mt-1 block text-xs text-slate-600">With {r.markerName}</span>}
                    </td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{formatMoney(r.feePence)}</td>
                    <td className="max-w-xs py-2.5 pr-4 text-slate-700">{r.reason ?? "—"}</td>
                    <td className="py-2.5 pr-4 text-slate-700">
                      {r.state === "done" ? (
                        <>
                          {r.totalBefore ?? "—"} to {r.totalAfter ?? "—"}
                          {r.changed === false ? " (no change)" : ""}
                        </>
                      ) : (
                        "—"
                      )}
                      {r.refundDue && (
                        <span className="mt-1 block text-xs text-slate-600">
                          {r.refundedAt ? `Refunded ${formatLondon(r.refundedAt)}` : `Refund of ${formatMoney(r.feePence)} owed`}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5">
                      <div className="flex flex-wrap gap-2">
                        {actions.map((a) => (
                          <button key={a} type="button" disabled={busy} onClick={() => open({ action: a, row: r } as Target)} className={QUIET}>
                            {LABEL[a]}
                          </button>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {dialog}
    </div>
  );
}
