import "server-only";
import { revalidatePath } from "next/cache";
import { isExamLevel, seriesMessageFor, type ExamLevel } from "@stem/shared";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/uuid";
import { parseSeriesList, parseTellPreview, seriesNameProblem, tellParentsDone, type ProgressResult, type SeriesOption, type TellPreview } from "@/lib/levels-series";

/**
 * Series, and the level and series of an exam, as the staff pages use them. The database decides who may read or change
 * them and re-checks every rule; the actions call these after their own requireStaff.
 */

const GENERIC = "Something went wrong. Please try again.";

function codeOf(data: unknown): string | undefined {
  return data && typeof data === "object" && !Array.isArray(data) && typeof (data as { code?: unknown }).code === "string"
    ? (data as { code: string }).code
    : undefined;
}

function answered(data: unknown, error: unknown): boolean {
  return !error && !!data && typeof data === "object" && !Array.isArray(data) && (data as { ok?: unknown }).ok === true;
}

/** Every series, newest first (at most 500; `more` says there are others). Empty, with `failed`, when it cannot be read. */
export async function loadSeries(): Promise<{ series: SeriesOption[]; more: boolean; failed: boolean }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("exam_series_list");
  const parsed = error ? null : parseSeriesList(data);
  return parsed ? { ...parsed, failed: false } : { series: [], more: false, failed: true };
}

/** The level and series now on an exam, for the exam page's box. */
export async function loadExamLevelSeries(examId: string): Promise<{ level: ExamLevel | null; seriesId: string | null }> {
  const supabase = await createClient();
  const { data } = await supabase.from("exams").select("level, series_id").eq("id", examId).maybeSingle();
  return { level: data?.level ?? null, seriesId: data?.series_id ?? null };
}

function refresh() {
  revalidatePath("/admin/series");
  revalidatePath("/admin/exams");
  revalidatePath("/teacher/exams");
}

/** Adds a series (id null) or renames one. */
export async function saveSeries(id: string | null, name: string): Promise<ProgressResult> {
  if ((id !== null && !isUuid(id)) || typeof name !== "string") return { ok: false, message: GENERIC };
  const problem = seriesNameProblem(name);
  if (problem) return { ok: false, message: problem };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("exam_series_save", { p_id: id as unknown as string, p_name: name.trim() });
  if (!answered(data, error)) return { ok: false, message: seriesMessageFor(error ? undefined : codeOf(data)) };
  refresh();
  return { ok: true, message: id ? "Series renamed." : "Series added." };
}

/** Marks a series finished, or reopens it. */
export async function finishSeries(id: string, finished: boolean): Promise<ProgressResult> {
  if (!isUuid(id) || typeof finished !== "boolean") return { ok: false, message: GENERIC };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("exam_series_finish", { p_id: id, p_finished: finished });
  if (!answered(data, error)) return { ok: false, message: seriesMessageFor(error ? undefined : codeOf(data)) };
  refresh();
  return { ok: true, message: finished ? "Series marked finished." : "Series reopened." };
}

/** Sets the level and series of any exam (the admin box on the exam page). Null clears one. */
export async function setLevelSeries(examId: string, level: string | null, seriesId: string | null): Promise<ProgressResult> {
  if (!isUuid(examId) || (level !== null && !isExamLevel(level)) || (seriesId !== null && !isUuid(seriesId))) {
    return { ok: false, message: GENERIC };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("exam_level_series_set", {
    p_exam: examId,
    p_level: level as unknown as string,
    p_series: seriesId as unknown as string,
  });
  if (!answered(data, error)) return { ok: false, message: seriesMessageFor(error ? undefined : codeOf(data)) };
  revalidatePath(`/admin/exams/${examId}`);
  revalidatePath(`/admin/exams/${examId}/structure`);
  revalidatePath(`/teacher/exams/${examId}/structure`);
  refresh();
  return { ok: true, message: "Level and series saved." };
}

/** How many children's parents the next "Tell parents" would email (finished series only; the database says so). */
export async function tellParentsPreview(id: string): Promise<{ ok: true; preview: TellPreview } | { ok: false; message: string }> {
  if (!isUuid(id)) return { ok: false, message: GENERIC };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("series_tell_parents_preview", { p_series: id });
  if (!answered(data, error)) return { ok: false, message: seriesMessageFor(error ? undefined : codeOf(data)) };
  const preview = parseTellPreview(data);
  return preview ? { ok: true, preview } : { ok: false, message: GENERIC };
}

/**
 * Tells the parents: one email per child, queued, with the count the admin confirmed. When that count is no longer right
 * (a result was published or withdrawn meanwhile), says so and brings the new count, so the page can ask again.
 */
export async function tellParents(id: string, children: number): Promise<{ ok: true; message: string } | { ok: false; message: string; preview?: TellPreview }> {
  if (!isUuid(id) || typeof children !== "number" || !Number.isInteger(children) || children < 0) return { ok: false, message: GENERIC };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("series_tell_parents", { p_series: id, p_children: children });
  if (!answered(data, error)) {
    const code = error ? undefined : codeOf(data);
    const message = seriesMessageFor(code);
    if (code !== "count_changed") return { ok: false, message };
    const again = await tellParentsPreview(id);
    return again.ok ? { ok: false, message, preview: again.preview } : { ok: false, message };
  }
  const queued = (data as { queued?: unknown }).queued;
  if (typeof queued !== "number" || !Number.isInteger(queued) || queued < 0) return { ok: false, message: GENERIC };
  return { ok: true, message: tellParentsDone(queued) };
}
