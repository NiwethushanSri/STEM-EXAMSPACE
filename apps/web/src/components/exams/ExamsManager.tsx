"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Badge, Card } from "@/components/AppShell";
import { ConfirmDialog } from "@/components/accounts/ConfirmDialog";
import { ExamForm } from "@/components/exams/ExamForm";
import { saveExamAction, setExamStatusAction, type ExamActionResult } from "@/app/admin/exams/actions";
import type { ExamRow, SubjectOption, VenueOption } from "@/lib/exams-staff";
import type { SeriesOption } from "@/lib/levels-series";
import { SITTING_LABEL } from "@/lib/exam-form";
import { levelLabel } from "@stem/shared";
import { formatLondon, formatPence } from "@/lib/money";
import { missingPaperWarning } from "@/lib/print-pack";

const STATUS_TONE = { draft: "slate", published: "green", cancelled: "red", completed: "blue" } as const;
const STATUS_LABEL = { draft: "Draft", published: "Published", cancelled: "Cancelled", completed: "Completed" } as const;

const money = (p: number) => (p === 0 ? "£0.00" : formatPence(p));

type Notice = { ok: boolean; message: string } | null;
type Confirm = { kind: "publish" | "cancel"; exam: ExamRow } | null;

/** The admin exams screen: list with seats and money, create or edit form, publish and cancel. */
export function ExamsManager({
  exams,
  subjects,
  venues,
  series,
  capped,
  unlevelled,
}: {
  exams: ExamRow[];
  subjects: SubjectOption[];
  venues: VenueOption[];
  series: SeriesOption[];
  capped: boolean;
  /** Exams whose results are published and which have no level yet. */
  unlevelled: number;
}) {
  const [editing, setEditing] = useState<ExamRow | "new" | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [busy, setBusy] = useState(false);
  const [statusFilter, setStatusFilter] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("");
  const [whenFilter, setWhenFilter] = useState("");
  const [nowMs] = useState(() => Date.now());
  const [, startTransition] = useTransition();

  function run(fn: () => Promise<ExamActionResult>): Promise<ExamActionResult> {
    setBusy(true);
    return new Promise((resolve) => {
      startTransition(async () => {
        let res: ExamActionResult;
        try {
          res = await fn();
        } catch {
          res = { ok: false, message: "Something went wrong. Please try again." };
        }
        setBusy(false);
        resolve(res);
      });
    });
  }

  async function save(raw: Record<string, string>) {
    setFormError(null);
    setNotice(null);
    const res = await run(() => saveExamAction(raw));
    if (res.ok) {
      setEditing(null);
      setNotice(res);
    } else {
      setFormError(res.message);
    }
  }

  async function changeStatus(kind: "publish" | "cancel", exam: ExamRow) {
    setNotice(null);
    const res = await run(() => setExamStatusAction(exam.id, kind === "publish" ? "published" : "cancelled"));
    setConfirm(null);
    setNotice(res);
  }

  const noSubjects = subjects.length === 0;
  // Upcoming and past are judged against the time the page loaded.
  const shown = exams.filter(
    (e) =>
      (!statusFilter || e.status === statusFilter) &&
      (!subjectFilter || String(e.subjectId) === subjectFilter) &&
      (!whenFilter || (whenFilter === "upcoming") === (Date.parse(e.startsAt) > nowMs)),
  );

  return (
    <div className="space-y-5">
      {notice &&
        (notice.ok ? (
          <div role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-900">{notice.message}</div>
        ) : (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{notice.message}</div>
        ))}

      <div className="flex flex-wrap justify-end gap-2">
        <Link href="/admin/exams/scan-check" className="rounded border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-50">
          Check a scan
        </Link>
        <button
          type="button"
          disabled={noSubjects}
          onClick={() => {
            setFormError(null);
            setNotice(null);
            setEditing("new");
          }}
          className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
        >
          New exam
        </button>
      </div>

      {editing && (
        <ExamForm
          key={editing === "new" ? "new" : editing.id}
          withPrice
          subjects={subjects}
          venues={venues}
          series={series}
          exam={editing === "new" ? null : editing}
          busy={busy}
          error={formError}
          onSubmit={save}
          onCancel={() => setEditing(null)}
        />
      )}

      {unlevelled > 0 && (
        <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {unlevelled} {unlevelled === 1 ? "exam" : "exams"} with published results {unlevelled === 1 ? "has" : "have"} no level yet.
        </p>
      )}

      <Card title="All exams">
        <div className="mb-3 flex flex-wrap gap-3 text-sm">
          <label className="flex items-center gap-2">
            Status
            <select aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded border border-slate-300 bg-white px-2 py-1">
              <option value="">All</option>
              {(Object.keys(STATUS_LABEL) as (keyof typeof STATUS_LABEL)[]).map((s) => (
                <option key={s} value={s}>{STATUS_LABEL[s]}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            Subject
            <select aria-label="Filter by subject" value={subjectFilter} onChange={(e) => setSubjectFilter(e.target.value)} className="rounded border border-slate-300 bg-white px-2 py-1">
              <option value="">All</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            When
            <select aria-label="Filter by date" value={whenFilter} onChange={(e) => setWhenFilter(e.target.value)} className="rounded border border-slate-300 bg-white px-2 py-1">
              <option value="">All</option>
              <option value="upcoming">Upcoming</option>
              <option value="past">Past</option>
            </select>
          </label>
        </div>
        {capped && <p className="mb-3 text-xs text-slate-500">Showing the newest 500 exams.</p>}
        {shown.length === 0 ? (
          <p className="text-sm text-slate-500">{exams.length === 0 ? "No exams yet. Create one to get started." : "No exams match these filters."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  {["When (UK time)", "Exam", "Where", "Status", "Booked", "Price", "Net taken", "Actions"].map((h) => (
                    <th key={h} className="py-2 pr-4 font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((e) => (
                  <ExamTableRow
                    key={e.id}
                    e={e}
                    busy={busy}
                    nowMs={nowMs}
                    onEdit={() => {
                      setFormError(null);
                      setNotice(null);
                      setEditing(e);
                    }}
                    onPublish={() => setConfirm({ kind: "publish", exam: e })}
                    onCancel={() => setConfirm({ kind: "cancel", exam: e })}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {confirm && (
        <ConfirmDialog
          title={confirm.kind === "publish" ? "Publish this exam?" : "Cancel this exam?"}
          confirmLabel={confirm.kind === "publish" ? "Publish exam" : "Cancel exam"}
          tone={confirm.kind === "publish" ? "primary" : "danger"}
          busy={busy}
          onConfirm={() => changeStatus(confirm.kind, confirm.exam)}
          onCancel={() => setConfirm(null)}
        >
          {confirm.kind === "publish" ? (
            <p>
              <strong>{confirm.exam.title}</strong> will appear on the public timetable and families can book it straight away.
            </p>
          ) : (
            <div className="space-y-2">
              <p>
                <strong>{confirm.exam.title}</strong> will be cancelled and its {confirm.exam.seatsSold} booked seat
                {confirm.exam.seatsSold === 1 ? "" : "s"} released. This cannot be undone.
              </p>
              <p>Unpaid bookings are cancelled. Paid bookings are flagged for a refund, which you then pay back yourself.</p>
            </div>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}

function ExamTableRow({
  e,
  busy,
  nowMs,
  onEdit,
  onPublish,
  onCancel,
}: {
  e: ExamRow;
  busy: boolean;
  nowMs: number;
  onEdit: () => void;
  onPublish: () => void;
  onCancel: () => void;
}) {
  const canEdit = e.status === "draft" || e.status === "published";
  const refundTotal = e.refundsDue.reduce((s, r) => s + r.pence, 0);
  return (
    <>
      <tr data-testid="exam-row" className="border-b border-slate-100 align-top last:border-0">
        <td className="py-2.5 pr-4 whitespace-nowrap">{formatLondon(e.startsAt)}</td>
        <td className="py-2.5 pr-4">
          <div className="font-medium text-slate-900">{e.title}</div>
          <div className="text-xs text-slate-500">
            {e.subject}
            {e.paper ? ` · ${e.paper}` : ""} · {e.durationMinutes} min
          </div>
          <div className="text-xs text-slate-500">{e.level ? levelLabel(e.level) : <span className="text-amber-800">No level</span>}</div>
        </td>
        <td className="py-2.5 pr-4">
          <div className="text-xs font-medium text-slate-500">{SITTING_LABEL[e.format]}</div>
          {e.centres.map((c) => (
            <div key={c.id} data-testid="exam-centre">
              {c.venue} · {c.room}
              <span className="ml-2 text-xs text-slate-500">
                {e.status === "cancelled" ? `${c.seatLimit} seats` : `${c.seatsSold} of ${c.seatLimit} seats`}
              </span>
            </div>
          ))}
        </td>
        <td className="py-2.5 pr-4">
          <div className="flex flex-wrap gap-1">
            <Badge tone={STATUS_TONE[e.status]}>{STATUS_LABEL[e.status]}</Badge>
            {e.bookingClosed && <Badge tone="amber">Booking closed</Badge>}
            {e.status === "draft" && !e.priceConfirmed && <Badge tone="amber">Price not confirmed</Badge>}
            {missingPaperWarning(e, new Date(nowMs)) && <Badge tone="amber">No paper uploaded</Badge>}
          </div>
        </td>
        <td className="py-2.5 pr-4 whitespace-nowrap">{e.status === "cancelled" ? "Released" : e.homeBooked > 0 ? `${e.seatsSold} (${e.homeBooked} at home)` : e.seatsSold}</td>
        <td className="py-2.5 pr-4 whitespace-nowrap">{e.pricePence === null ? "" : formatPence(e.pricePence)}</td>
        <td className="py-2.5 pr-4 whitespace-nowrap">{money(e.moneyPence)}</td>
        <td className="py-2.5">
          <div className="flex flex-wrap gap-2">
            <Link href={`/admin/exams/${e.id}`} className="rounded border border-slate-300 px-3 py-1 text-xs hover:bg-slate-50">
              Paper and print
            </Link>
            {canEdit && (
              <button type="button" onClick={onEdit} disabled={busy} className="rounded border border-slate-300 px-3 py-1 text-xs hover:bg-slate-50 disabled:opacity-60">
                Edit
              </button>
            )}
            {e.status === "draft" && (
              <button
                type="button"
                onClick={onPublish}
                disabled={busy || !e.priceConfirmed}
                title={e.priceConfirmed ? undefined : "Edit and save the exam to confirm its price first"}
                className="rounded bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                Publish
              </button>
            )}
            {e.status === "published" && (
              <button type="button" onClick={onCancel} disabled={busy} className="rounded border border-red-300 px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-60">
                Cancel exam
              </button>
            )}
          </div>
        </td>
      </tr>
      {e.status === "cancelled" && (
        <tr data-testid="exam-refunds" className="border-b border-slate-100 bg-red-50/50">
          <td colSpan={8} className="px-3 py-2 text-sm">
            {e.refundsDue.length === 0 ? (
              <span className="text-slate-600">Cancelled. No bookings are waiting for a refund.</span>
            ) : (
              <div>
                <p className="font-medium text-red-800">
                  Refunds due: {e.refundsDue.length} booking{e.refundsDue.length === 1 ? "" : "s"}, {money(refundTotal)} in total
                </p>
                <ul className="mt-1 list-disc pl-5 text-slate-700">
                  {e.refundsDue.map((r) => (
                    <li key={r.bookingId}>
                      {r.student}: {money(r.pence)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
