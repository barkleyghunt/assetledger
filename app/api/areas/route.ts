import { connection } from "next/server";
import { getSql } from "@/lib/db";
import { requireMember } from "@/lib/auth/roles";
import { logDbError } from "@/lib/db-error";
import { AreaInputError, areaCode, areaInput, drawingChanged, type Area, type Box } from "@/lib/areas";
import { markCurrent, type DocumentKind } from "@/lib/documents";

// The project map for signed-in members: which drawing is the key plan, and the areas on it.
// GET → { keyPlan: { documentId, page } | null, areas }
// POST { keyPlan: { documentId, page } } sets the key plan.
// POST { area, create: true } adds an area (409 if the code is taken); POST { area } updates one.
// POST { confirmPrimary: "S" } — the consultant confirms the area's drawing as the primary one for
// documentation. A consultant's own save confirms it too; anyone else's change to the drawing clears it.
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
    const areas = (await sql`SELECT code, name, kind, box, document_id AS "documentId", page, crop, rotate, role, primary_by AS "primaryBy", primary_at AS "primaryAt" FROM project_areas ORDER BY kind, code`) as (Area & { role: string })[];
    return Response.json({ keyPlan: plan[0]?.value ?? null, areas, me: { name: who.name, role: who.role } });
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
    // Move areas from a superseded drawing to its current revision, keeping page and crop.
    // { switchDrawing: "S" } for one area, { switchDrawing: "*" } for every area on an old revision.
    if (typeof b.switchDrawing === "string") {
      const docs = (await sql`SELECT id, kind, reference, uploaded_at AS "uploadedAt", replaces FROM project_documents`) as { id: string; kind: DocumentKind; reference: string; uploadedAt: string; replaces: string | null }[];
      const status = new Map(markCurrent(docs.map((d) => ({ ...d, uploadedAt: new Date(d.uploadedAt).toISOString() }))).map((d) => [d.id, d.replacedBy]));
      const targets = (await (b.switchDrawing === "*" ? sql`SELECT code, role, document_id AS "documentId" FROM project_areas` : sql`SELECT code, role, document_id AS "documentId" FROM project_areas WHERE code = ${areaCode(b.switchDrawing)}`)) as { code: string; role: string; documentId: string | null }[];
      const moves = targets.filter((t) => t.documentId && status.get(t.documentId)).filter((t) => !(who.role === "Contractor" && t.role === "Consultant"));
      const confirm = who.role === "Consultant";
      for (const t of moves) {
        await sql`UPDATE project_areas SET document_id = ${status.get(t.documentId!)!}, updated_by = ${who.name}, updated_at = now(),
          primary_by = ${confirm ? who.name : null}, primary_at = ${confirm ? new Date().toISOString() : null} WHERE code = ${t.code}`;
      }
      const skipped = targets.filter((t) => t.documentId && status.get(t.documentId)).length - moves.length;
      return Response.json({ switched: moves.map((t) => t.code), skipped });
    }
    if (typeof b.confirmPrimary === "string") {
      if (who.role !== "Consultant") return Response.json({ error: "Only the consultant confirms the primary drawing." }, { status: 403 });
      const code = areaCode(b.confirmPrimary);
      const rows = (await sql`UPDATE project_areas SET primary_by = ${who.name}, primary_at = now() WHERE code = ${code} AND document_id IS NOT NULL RETURNING code`) as unknown[];
      return rows.length ? Response.json({ ok: true }) : Response.json({ error: "Choose the area's drawing first." }, { status: 409 });
    }
    const a = areaInput((b.area ?? {}) as Record<string, unknown>);
    const byConsultant = who.role === "Consultant" && !!a.documentId;
    if (!(await exists(a.documentId))) return Response.json({ error: "Document not found." }, { status: 404 });
    const box = a.box ? JSON.stringify(a.box) : null;
    const crop = a.crop ? JSON.stringify(a.crop) : null;
    if (b.create === true) {
      const added = (await sql`
        INSERT INTO project_areas (code, name, kind, box, document_id, page, crop, rotate, updated_by, role, primary_by, primary_at)
        VALUES (${a.code}, ${a.name}, ${a.kind}, ${box}::jsonb, ${a.documentId}, ${a.page}, ${crop}::jsonb, ${a.rotate ?? 0}, ${who.name}, ${who.role},
          ${byConsultant ? who.name : null}, ${byConsultant ? new Date().toISOString() : null})
        ON CONFLICT (code) DO NOTHING RETURNING code`) as unknown[];
      if (!added.length) return Response.json({ error: `There is already an area ${a.code}. Click it on the plan to change it, or use another code.` }, { status: 409 });
      return Response.json({ area: a }, { status: 201 });
    }
    const now = (await sql`SELECT role, document_id AS "documentId", page, crop, rotate, primary_by AS "primaryBy", primary_at AS "primaryAt" FROM project_areas WHERE code = ${a.code}`) as { role: string; documentId: string | null; page: number; crop: Box | null; rotate: number; primaryBy: string | null; primaryAt: string | null }[];
    if (!now.length) return Response.json({ error: "Area not found." }, { status: 404 });
    if (who.role === "Contractor" && now[0].role === "Consultant") return consultantOnly(`area ${a.code}`);
    // Keep the confirmation if the drawing itself is unchanged; a consultant's save confirms it.
    const keep = !drawingChanged(now[0], a);
    const primaryBy = byConsultant ? who.name : keep ? now[0].primaryBy : null;
    const primaryAt = byConsultant ? new Date().toISOString() : keep ? now[0].primaryAt : null;
    await sql`
      UPDATE project_areas SET name = ${a.name}, kind = ${a.kind}, box = ${box}::jsonb, document_id = ${a.documentId}, page = ${a.page}, crop = ${crop}::jsonb, rotate = ${a.rotate ?? 0},
        updated_by = ${who.name}, role = ${who.role}, updated_at = now(), primary_by = ${primaryBy}, primary_at = ${primaryAt}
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
