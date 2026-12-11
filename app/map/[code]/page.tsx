import { Suspense } from "react";
import AreaView from "../area-view";

// One area of the project map: its drawing with every element on it, and the tagging tool.
async function Area({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  let area = code;
  try {
    area = decodeURIComponent(code);
  } catch {
    // A stray % in the address: use it as written.
  }
  return <AreaView code={area.toUpperCase()} />;
}

export default function AreaPage({ params }: { params: Promise<{ code: string }> }) {
  return <Suspense fallback={<main style={{ padding: 32 }}>Loading area…</main>}><Area params={params} /></Suspense>;
}
