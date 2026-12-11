import { connection } from "next/server";
import { getSql } from "@/lib/db";
import { requireMember } from "@/lib/auth/roles";
import { logDbError } from "@/lib/db-error";
import { AreaInputError, areaCode } from "@/lib/areas";
import { loadHistory } from "@/lib/workflow-store";

// Where elements sit on their area drawings.
// GET [?area=S] → { positions: [{ elementId, areaCode, x, y }] }

const failed = (error: unknown) => {
  if (error instanceof AreaInputError) return Response.json({ error: error.message }, { status: 400 });
  logDbError("positions", error);
  return Response.json({ error: "Database unavailable." }, { status: 503 });
};

export async function GET(request: Request) {
  await connection();
  const who = await requireMember();
  if (who instanceof Response) return who;
  try {
    const raw = new URL(request.url).searchParams.get("area");
    const sql = getSql();
    const positions = raw
      ? await sql`SELECT element_id AS "elementId", area_code AS "areaCode", x, y FROM element_positions WHERE area_code = ${areaCode(raw)}`
      : await sql`SELECT element_id AS "elementId", area_code AS "areaCode", x, y FROM element_positions`;
    return Response.json({ positions });
  } catch (error) {
    return failed(error);
  }
}

// POST { elementId, areaCode, x, y } places or moves one element; POST { areaCode, placements: [{ elementId, x, y }] }
// places many (e.g. panels read from a drawing). x, y are fractions of the whole sheet.
// Each element must exist in the workflow. A contractor can't move what the consultant placed.
export async function POST(request: Request) {
  await connection();
  const who = await requireMember();
  if (who instanceof Response) return who;
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const raw = Array.isArray(b?.placements) ? (b!.placements as Record<string, unknown>[]) : [b ?? {}];
  if (raw.length === 0 || raw.length > 500) return Response.json({ error: "Place between 1 and 500 elements at a time." }, { status: 400 });
  const inside = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
  const placements = raw.map((p) => ({ elementId: typeof p?.elementId === "string" ? p.elementId.trim().toUpperCase() : "", x: p?.x, y: p?.y }));
  if (placements.some((p) => !/^[A-Z0-9][A-Z0-9-]{0,39}$/.test(p.elementId) || !inside(p.x) || !inside(p.y))) return Response.json({ error: "Give an element and a point on the drawing." }, { status: 400 });
  try {
    const code = areaCode(b?.areaCode);
    const sql = getSql();
    if (!((await sql`SELECT 1 FROM project_areas WHERE code = ${code}`) as unknown[]).length) return Response.json({ error: "Area not found." }, { status: 404 });
    const { model } = await loadHistory();
    const known = new Set(model.elements.map((e) => e.id.toUpperCase()));
    const missing = placements.find((p) => !known.has(p.elementId));
    if (missing) return Response.json({ error: `No element ${missing.elementId} in the workflow.` }, { status: 404 });
    const ids = placements.map((p) => p.elementId);
    const byConsultant = (await sql`SELECT element_id AS "id", role FROM element_positions WHERE element_id = ANY(${ids})`) as { id: string; role: string }[];
    const locked = byConsultant.find((r) => r.role === "Consultant");
    if (who.role === "Contractor" && locked) return Response.json({ error: `The consultant placed ${locked.id}. Ask them to move it.` }, { status: 403 });
    for (const p of placements) {
      await sql`
        INSERT INTO element_positions (element_id, area_code, x, y, updated_by, role) VALUES (${p.elementId}, ${code}, ${p.x as number}, ${p.y as number}, ${who.name}, ${who.role})
        ON CONFLICT (element_id) DO UPDATE SET area_code = EXCLUDED.area_code, x = EXCLUDED.x, y = EXCLUDED.y, updated_by = EXCLUDED.updated_by, role = EXCLUDED.role, updated_at = now()`;
    }
    return Response.json({ ok: true, placed: placements.length });
  } catch (error) {
    return failed(error);
  }
}
