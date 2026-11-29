import { Suspense } from "react";
import Link from "next/link";
import { AppShell, Card } from "@/components/AppShell";
import { StructureEditor } from "@/components/marking/StructureEditor";
import { TopicTagger } from "@/components/progress/TopicTagger";
import { loadExamStructure } from "@/lib/exam-structure-server";
import { loadExamTopics } from "@/lib/topics-server";
import { markSchemeBeginAction, markSchemeRemoveAction, markSchemeStoredAction, saveExamTagsAction, saveStructureAction } from "../actions";

async function Body({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { exam, view, problem } = await loadExamStructure(id, ["admin", "owner"]);
  const tags = view ? await loadExamTopics(exam.id) : null;
  return (
    <div className="space-y-5">
      <div>
        <Link href={`/admin/exams/${exam.id}`} className="text-sm text-blue-700 underline">
          Back to the exam
        </Link>
        <h2 className="mt-2 text-lg font-semibold text-slate-900">
          {exam.title}
          {exam.paper ? ` (${exam.paper})` : ""}
        </h2>
        <p className="text-sm text-slate-500">{exam.subject}</p>
      </div>
      {view ? (
        <StructureEditor
          examId={exam.id}
          initial={view}
          canChangeLocked
          actions={{ save: saveStructureAction, fileBegin: markSchemeBeginAction, fileStored: markSchemeStoredAction, fileRemove: markSchemeRemoveAction }}
        />
      ) : (
        <Card>
          <p role="alert" className="text-sm text-red-700">
            {problem}
          </p>
        </Card>
      )}
      {tags && (
        <TopicTagger
          examId={exam.id}
          view={tags.view}
          levelRequired={tags.levelRequired}
          problem={tags.problem}
          examHref={`/admin/exams/${exam.id}`}
          topicsHref="/admin/topics"
          save={saveExamTagsAction}
        />
      )}
    </div>
  );
}

export default function AdminExamStructurePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AppShell role="admin" title="Questions and mark scheme">
      <Suspense fallback={<p className="text-sm text-slate-500">Loading questions...</p>}>
        <Body params={params} />
      </Suspense>
    </AppShell>
  );
}
