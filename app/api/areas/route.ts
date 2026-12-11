import { connection } from "next/server";
import { getSql } from "@/lib/db";
import { requireMember } from "@/lib/auth/roles";
import { logDbError } from "@/lib/db-error";
import { AreaInputError, areaCode, areaInput, type Area } from "@/lib/areas";

// The project map for signed-in members: which drawing is the key plan, and the areas on it.
// GET → { keyPlan: { documentId, page } | null, areas }
// POST { keyPlan: { documentId, page } } sets the key plan.
// POST { area, create: true } adds an area (409 if the code is taken); POST { area } updates one.
// DELETE ?code=S removes an area from the map (its drawings and elements are untouched).
// These are layout settings, so they can be changed, but a contractor can't change or remove
// what the consultant set up.

const failed = (error: unknown) => {
  if (error instanceof AreaInputError) return Response.json({ error: error.message }, { status: 400 });
  logDbError("areas", error);
  return Response.json({ error: "Database unavailable." }, { status: 503 });
};
const consultantOnly = (what: string) => Response.json({ error: `The consultant set up ${what}. Ask them to change it.` }, { status: 403 });

export async function GET() {
  await connection();
  const who = await requireMember();
  if (who instanceof Response) return who;
  try {
    const sql = getSql();
    const plan = (await sql`SELECT value FROM project_settings WHERE key = 'key_plan'`) as { value: { documentId: string; page: number } }[];
    const areas = (await sql`SELECT code, name, kind, box, document_id AS "documentId", page, crop, rotate, role FROM project_areas ORDER BY kind, code`) as (Area & { role: string })[];
    return Response.json({ keyPlan: plan[0]?.value ?? null, areas });
  } catch (error) {
    return failed(error);
  }
}

export async function POST(request: Request) {
  await connection();
  const who = await requireMember();
  if (who instanceof Response) return who;
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return Response.json({ error: "Body must be JSON." }, { status: 400 });
  try {
    const sql = getSql();
    const exists = async (id: string | null) => !id || ((await sql`SELECT 1 FROM project_documents WHERE id = ${id}`) as unknown[]).length > 0;
    if (b.keyPlan) {
      const k = b.keyPlan as Record<string, unknown>;
      const documentId = typeof k.documentId === "string" ? k.documentId : "";
      const page = Number(k.page ?? 1);
      if (!documentId || !Number.isInteger(page) || page < 1 || page > 2000) throw new AreaInputError("Choose a drawing and page for the key plan.");
      if (!(await exists(documentId))) return Response.json({ error: "Document not found." }, { status: 404 });
      const now = (await sql`SELECT role FROM project_settings WHERE key = 'key_plan'`) as { role: string }[];
      if (who.role === "Contractor" && now[0]?.role === "Consultant") return consultantOnly("the key plan");
      await sql`
        INSERT INTO project_settings (key, value, updated_by, role) VALUES ('key_plan', ${JSON.stringify({ documentId, page })}::jsonb, ${who.name}, ${who.role})
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, role = EXCLUDED.role, updated_at = now()`;
      return Response.json({ ok: true });
    }
    const a = areaInput((b.area ?? {}) as Record<string, unknown>);
    if (!(await exists(a.documentId))) return Response.json({ error: "Document not found." }, { status: 404 });
    const box = a.box ? JSON.stringify(a.box) : null;
    const crop = a.crop ? JSON.stringify(a.crop) : null;
    if (b.create === true) {
      const added = (await sql`
        INSERT INTO project_areas (code, name, kind, box, document_id, page, crop, rotate, updated_by, role)
        VALUES (${a.code}, ${a.name}, ${a.kind}, ${box}::jsonb, ${a.documentId}, ${a.page}, ${crop}::jsonb, ${a.rotate ?? 0}, ${who.name}, ${who.role})
        ON CONFLICT (code) DO NOTHING RETURNING code`) as unknown[];
      if (!added.length) return Response.json({ error: `There is already an area ${a.code}. Click it on the plan to change it, or use another code.` }, { status: 409 });
      return Response.json({ area: a }, { status: 201 });
    }
    const now = (await sql`SELECT role FROM project_areas WHERE code = ${a.code}`) as { role: string }[];
    if (!now.length) return Response.json({ error: "Area not found." }, { status: 404 });
    if (who.role === "Contractor" && now[0].role === "Consultant") return consultantOnly(`area ${a.code}`);
    await sql`
      UPDATE project_areas SET name = ${a.name}, kind = ${a.kind}, box = ${box}::jsonb, document_id = ${a.documentId}, page = ${a.page}, crop = ${crop}::jsonb, rotate = ${a.rotate ?? 0},
        updated_by = ${who.name}, role = ${who.role}, updated_at = now()
      WHERE code = ${a.code}`;
    return Response.json({ area: a });
  } catch (error) {
    return failed(error);
  }
}

export async function DELETE(request: Request) {
  await connection();
  const who = await requireMember();
  if (who instanceof Response) return who;
  try {
    const sql = getSql();
    const code = areaCode(new URL(request.url).searchParams.get("code"));
    const now = (await sql`SELECT role FROM project_areas WHERE code = ${code}`) as { role: string }[];
    if (!now.length) return Response.json({ error: "Area not found." }, { status: 404 });
    if (who.role === "Contractor" && now[0].role === "Consultant") return consultantOnly(`area ${code}`);
    const placed = (await sql`SELECT count(*)::int AS n FROM element_positions WHERE area_code = ${code}`) as { n: number }[];
    if (placed[0]?.n) return Response.json({ error: `${placed[0].n} element${placed[0].n === 1 ? " is" : "s are"} placed on ${code}. Move them to another area first.` }, { status: 409 });
    await sql`DELETE FROM project_areas WHERE code = ${code}`;
    return Response.json({ ok: true });
  } catch (error) {
    return failed(error);
  }
}
