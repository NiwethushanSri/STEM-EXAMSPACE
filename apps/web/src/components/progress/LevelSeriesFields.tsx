"use client";

import { useState, useTransition } from "react";
import { EXAM_LEVELS } from "@stem/shared";
import { Card } from "@/components/AppShell";
import { inputClass, labelClass } from "@/components/AuthLayout";
import { orderSeries, type ProgressResult, type SeriesOption } from "@/lib/levels-series";

/**
 * The "Level" and "Series" selects ("Not set" first). A series that is finished can still be chosen, so finished ones come
 * after the open ones, marked. Used in the exam form and in the box on the admin exam page.
 */
export function LevelSeriesFields({
  idPrefix,
  level,
  series,
  seriesOptions,
  onLevel,
  onSeries,
}: {
  idPrefix: string;
  level: string;
  series: string;
  seriesOptions: SeriesOption[];
  onLevel: (v: string) => void;
  onSeries: (v: string) => void;
}) {
  const ordered = orderSeries(seriesOptions);
  // A series the list does not carry (the list holds the newest 500) is kept, so saving does not drop it by accident.
  const unlisted = series && !ordered.some((s) => s.id === series);
  return (
    <>
      <div>
        <label htmlFor={`${idPrefix}-level`} className={labelClass}>Level</label>
        <select id={`${idPrefix}-level`} value={level} onChange={(e) => onLevel(e.target.value)} className={inputClass}>
          <option value="">Not set</option>
          {EXAM_LEVELS.map((l) => (
            <option key={l.value} value={l.value}>{l.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`${idPrefix}-series`} className={labelClass}>Series</label>
        <select id={`${idPrefix}-series`} value={series} onChange={(e) => onSeries(e.target.value)} className={inputClass}>
          <option value="">Not set</option>
          {unlisted && <option value={series}>Current series</option>}
          {ordered.map((s) => (
            <option key={s.id} value={s.id}>{s.finished ? `${s.name} (finished)` : s.name}</option>
          ))}
        </select>
      </div>
    </>
  );
}

/** The admin exam page's box: the level and series of any exam, at any time, saved on their own. */
export function LevelSeriesBox({
  examId,
  level,
  seriesId,
  seriesOptions,
  save,
}: {
  examId: string;
  level: string | null;
  seriesId: string | null;
  seriesOptions: SeriesOption[];
  save: (examId: string, level: string | null, seriesId: string | null) => Promise<ProgressResult>;
}) {
  const [l, setL] = useState(level ?? "");
  const [s, setS] = useState(seriesId ?? "");
  const [notice, setNotice] = useState<ProgressResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();

  function submit() {
    setBusy(true);
    setNotice(null);
    startTransition(async () => {
      let res: ProgressResult;
      try {
        res = await save(examId, l || null, s || null);
      } catch {
        res = { ok: false, message: "Something went wrong. Please try again." };
      }
      setBusy(false);
      setNotice(res);
    });
  }

  return (
    <Card title="Level and series">
      <div className="grid gap-4 sm:grid-cols-2">
        <LevelSeriesFields idPrefix="box" level={l} series={s} seriesOptions={seriesOptions} onLevel={setL} onSeries={setS} />
      </div>
      <p className="mt-2 text-xs text-slate-500">
        The level decides which topics the questions can carry. Progress lines follow the level and the series.
      </p>
      {notice && (
        <p
          role={notice.ok ? "status" : "alert"}
          className={`mt-3 rounded-lg border px-3 py-2 text-sm ${notice.ok ? "border-green-200 bg-green-50 text-green-900" : "border-red-200 bg-red-50 text-red-800"}`}
        >
          {notice.message}
        </p>
      )}
      <div className="mt-3 flex justify-end">
        <button
          type="button"
          onClick={submit}
          disabled={busy}
          className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {busy ? "Saving..." : "Save level and series"}
        </button>
      </div>
    </Card>
  );
}
