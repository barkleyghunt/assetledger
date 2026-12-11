import { connection } from "next/server";
import { getSql } from "@/lib/db";
import { requireMember } from "@/lib/auth/roles";
import { logDbError } from "@/lib/db-error";
import { AreaInputError, areaCode } from "@/lib/areas";
import { loadHistory } from "@/lib/workflow-store";

// Where elements sit on their area drawings.
// GET [?area=S] → { positions: [{ elementId, areaCode, x, y }] }
// POST { elementId, areaCode, x, y } places or moves one element (x, y: fractions of the drawing).
// The element must exist in the workflow. A contractor can't move what the consultant placed.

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

export async function POST(request: Request) {
  await connection();
  const who = await requireMember();
  if (who instanceof Response) return who;
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const elementId = typeof b?.elementId === "string" ? b.elementId.trim().toUpperCase() : "";
  const inside = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
  if (!/^[A-Z0-9][A-Z0-9-]{0,39}$/.test(elementId) || !inside(b?.x) || !inside(b?.y)) return Response.json({ error: "Give an element and a point on the drawing." }, { status: 400 });
  try {
    const code = areaCode(b?.areaCode);
    const sql = getSql();
    if (!((await sql`SELECT 1 FROM project_areas WHERE code = ${code}`) as unknown[]).length) return Response.json({ error: "Area not found." }, { status: 404 });
    const { model } = await loadHistory();
    if (!model.elements.some((e) => e.id.toUpperCase() === elementId)) return Response.json({ error: `No element ${elementId} in the workflow.` }, { status: 404 });
    const now = (await sql`SELECT role FROM element_positions WHERE element_id = ${elementId}`) as { role: string }[];
    if (who.role === "Contractor" && now[0]?.role === "Consultant") return Response.json({ error: `The consultant placed ${elementId}. Ask them to move it.` }, { status: 403 });
    await sql`
      INSERT INTO element_positions (element_id, area_code, x, y, updated_by, role) VALUES (${elementId}, ${code}, ${b!.x as number}, ${b!.y as number}, ${who.name}, ${who.role})
      ON CONFLICT (element_id) DO UPDATE SET area_code = EXCLUDED.area_code, x = EXCLUDED.x, y = EXCLUDED.y, updated_by = EXCLUDED.updated_by, role = EXCLUDED.role, updated_at = now()`;
    return Response.json({ ok: true });
  } catch (error) {
    return failed(error);
  }
}
