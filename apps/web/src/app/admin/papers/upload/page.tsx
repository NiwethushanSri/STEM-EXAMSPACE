import { redirect } from "next/navigation";

// The old "Upload papers" mock-up kept PDFs in one browser only. Exam papers and mark schemes are uploaded on
// the exam's own page, and answer scans in that exam's Scans section, so an old link lands on Exams.
export default function UploadPapers() {
  redirect("/admin/exams");
}
