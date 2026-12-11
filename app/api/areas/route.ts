import { connection } from "next/server";
import { getSql } from "@/lib/db";
import { requireMember } from "@/lib/auth/roles";
import { logDbError } from "@/lib/db-error";
import { AreaInputError, areaCode, areaInput, type Area } from "@/lib/areas";

// The project map for signed-in members: which drawing is the key plan, and the areas on it.
// GET → { keyPlan: { documentId, page } | null, areas }
// POST { keyPlan: { documentId, page } } sets the key plan; POST { area } adds or updates an area (by code).
// DELETE ?code=S removes an area from the map (its drawings and elements are untouched).

const failed = (error: unknown) => {
  if (error instanceof AreaInputError) return Response.json({ error: error.message }, { status: 400 });
  logDbError("areas", error);
  return Response.json({ error: "Database unavailable." }, { status: 503 });
};

export async function GET() {
  await connection();
  const who = await requireMember();
  if (who instanceof Response) return who;
  try {
    const sql = getSql();
    const plan = (await sql`SELECT value FROM project_settings WHERE key = 'key_plan'`) as { value: { documentId: string; page: number } }[];
    const areas = (await sql`SELECT code, name, kind, box, document_id AS "documentId", page FROM project_areas ORDER BY kind, code`) as Area[];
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
      if (!documentId || !Number.isInteger(page) || page < 1) throw new AreaInputError("Choose a drawing and page for the key plan.");
      if (!(await exists(documentId))) return Response.json({ error: "Document not found." }, { status: 404 });
      await sql`
        INSERT INTO project_settings (key, value, updated_by) VALUES ('key_plan', ${JSON.stringify({ documentId, page })}::jsonb, ${who.name})
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`;
      return Response.json({ ok: true });
    }
    const a = areaInput((b.area ?? {}) as Record<string, unknown>);
    if (!(await exists(a.documentId))) return Response.json({ error: "Document not found." }, { status: 404 });
    await sql`
      INSERT INTO project_areas (code, name, kind, box, document_id, page, updated_by, role)
      VALUES (${a.code}, ${a.name}, ${a.kind}, ${a.box ? JSON.stringify(a.box) : null}::jsonb, ${a.documentId}, ${a.page}, ${who.name}, ${who.role})
      ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, kind = EXCLUDED.kind, box = EXCLUDED.box, document_id = EXCLUDED.document_id,
        page = EXCLUDED.page, updated_by = EXCLUDED.updated_by, role = EXCLUDED.role, updated_at = now()`;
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
    const code = areaCode(new URL(request.url).searchParams.get("code"));
    const rows = (await getSql()`DELETE FROM project_areas WHERE code = ${code} RETURNING code`) as unknown[];
    return rows.length ? Response.json({ ok: true }) : Response.json({ error: "Area not found." }, { status: 404 });
  } catch (error) {
    return failed(error);
  }
}
