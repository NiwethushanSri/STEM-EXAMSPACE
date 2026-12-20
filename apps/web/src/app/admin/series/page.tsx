import { Suspense } from "react";
import { AppShell } from "@/components/AppShell";
import { SeriesManager } from "@/components/progress/SeriesManager";
import { loadSeries } from "@/lib/levels-series-server";
import { requireStaff } from "@/lib/staff-gate";
import { finishSeriesAction, saveSeriesAction, tellParentsAction, tellParentsPreviewAction } from "./actions";

async function Body() {
  await requireStaff(["admin", "owner"]);
  const { series, more, failed } = await loadSeries();
  return (
    <SeriesManager
      series={series}
      more={more}
      failed={failed}
      save={saveSeriesAction}
      finish={finishSeriesAction}
      preview={tellParentsPreviewAction}
      tell={tellParentsAction}
    />
  );
}

export default function AdminSeriesPage() {
  return (
    <AppShell role="admin" title="Series">
      <Suspense fallback={<p className="text-sm text-slate-500">Loading series...</p>}>
        <Body />
      </Suspense>
    </AppShell>
  );
}
