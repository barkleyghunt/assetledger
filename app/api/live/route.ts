import { connection } from "next/server";
import { getSql } from "@/lib/db";
import { requireMember } from "@/lib/auth/roles";
import { logDbError } from "@/lib/db-error";
import { HistoryError } from "@/app/workflow/workflow-ops";
import { nextReviewer, stages } from "@/app/workflow/workflow-model";
import { loadHistory } from "@/lib/workflow-store";

// Everything the live project view needs in one request, so it can refresh every few seconds:
// key plan, areas with their drawings, element statuses and positions, and area flags.
export async function GET() {
  await connection();
  const who = await requireMember();
  if (who instanceof Response) return who;
  try {
    const sql = getSql();
    const [plan, areas, docs, positions, history] = await Promise.all([
      sql`SELECT value FROM project_settings WHERE key = 'key_plan'`,
      sql`SELECT code, name, kind, box, document_id AS "documentId", page, crop, rotate, primary_by AS "primaryBy" FROM project_areas ORDER BY kind, code`,
      sql`SELECT id, file_name AS "fileName" FROM project_documents`,
      sql`SELECT element_id AS "elementId", area_code AS "areaCode", x, y FROM element_positions`,
      loadHistory(),
    ]);
    const { model, seq } = history;
    return Response.json({
      seq,
      me: { name: who.name, role: who.role },
      keyPlan: (plan as { value: unknown }[])[0]?.value ?? null,
      areas,
      files: Object.fromEntries((docs as { id: string; fileName: string }[]).map((d) => [d.id, d.fileName])),
      // turn: who has to act next (null once the journey is complete).
      elements: model.elements.map((e) => ({ id: e.id, name: e.name, light: e.light, stage: e.stage, turn: e.stage === stages.length - 1 && e.light === "green" ? null : nextReviewer(e) })),
      positions,
      flags: model.flags ?? [],
    });
  } catch (error) {
    if (error instanceof HistoryError) return Response.json({ error: `${error.message} Nothing was lost; the saved history is intact.` }, { status: 500 });
    logDbError("live", error);
    return Response.json({ error: "Database unavailable." }, { status: 503 });
  }
}
