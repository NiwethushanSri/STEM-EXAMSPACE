import { Suspense } from "react";
import { isExamLevel } from "@stem/shared";
import { AppShell } from "@/components/AppShell";
import { TopicsManager } from "@/components/progress/TopicsManager";
import { loadTopics, loadTopicSubjects } from "@/lib/topics-server";
import { reorderTopicsAction, retireTopicAction, saveTopicAction } from "./actions";

type Search = Promise<{ subject?: string | string[]; level?: string | string[] }>;

async function Body({ searchParams }: { searchParams: Search }) {
  const { subject, level } = await searchParams;
  const subjects = await loadTopicSubjects("teacher");
  // Only a subject on the list is read (a teacher's own); the database checks it again.
  const subjectId = typeof subject === "string" && /^\d{1,9}$/.test(subject) && subjects.some((s) => s.id === Number(subject)) ? Number(subject) : null;
  const chosenLevel = typeof level === "string" && isExamLevel(level) ? level : null;
  const loaded = subjectId !== null && chosenLevel !== null ? await loadTopics(subjectId, chosenLevel) : null;
  return (
    <TopicsManager
      basePath="/teacher/topics"
      subjects={subjects}
      subjectId={subjectId}
      level={chosenLevel}
      topics={loaded && !loaded.problem ? loaded.topics : null}
      problem={loaded?.problem ?? null}
      actions={{ save: saveTopicAction, reorder: reorderTopicsAction, retire: retireTopicAction }}
    />
  );
}

export default function TeacherTopicsPage({ searchParams }: { searchParams: Search }) {
  return (
    <AppShell role="teacher" title="Topics">
      <Suspense fallback={<p className="text-sm text-slate-500">Loading topics...</p>}>
        <Body searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
