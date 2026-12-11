import { Suspense } from "react";
import ReportView from "../report-view";

// The element ID is only known at request time, so it is read inside Suspense.
async function Report({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let element = id;
  try {
    element = decodeURIComponent(id);
  } catch {
    // A stray % in the address: use it as written.
  }
  return <ReportView id={element} />;
}

export default function ConditionReportPage({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<main style={{ padding: 32 }}>Preparing report…</main>}><Report params={params} /></Suspense>;
}
