import { randomUUID } from "node:crypto";
import { connection } from "next/server";
import { getSql } from "@/lib/db";
import { requireMember } from "@/lib/auth/roles";
import { logDbError } from "@/lib/db-error";
import { DocumentInputError, linkDetail } from "@/lib/documents";

// Links between an element and the sheets or spec sections that apply to it.
// POST { elementId, documentId, detail } adds one; DELETE ?id=… marks one removed (kept on record).
export async function POST(request: Request) {
  await connection();
  const who = await requireMember();
  if (who instanceof Response) return who;
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const elementId = typeof b?.elementId === "string" ? b.elementId.trim() : "";
  const documentId = typeof b?.documentId === "string" ? b.documentId : "";
  if (!elementId || elementId.length > 40 || !documentId) return Response.json({ error: "Choose an element and a document." }, { status: 400 });
  let detail: string;
  try {
    detail = linkDetail(b?.detail);
  } catch (error) {
    if (error instanceof DocumentInputError) return Response.json({ error: error.message }, { status: 400 });
    throw error;
  }
  try {
    const sql = getSql();
    const found = (await sql`SELECT 1 FROM project_documents WHERE id = ${documentId}`) as unknown[];
    if (!found.length) return Response.json({ error: "Document not found." }, { status: 404 });
    const id = randomUUID();
    await sql`INSERT INTO element_document_links (id, element_id, document_id, detail, added_by, role) VALUES (${id}, ${elementId}, ${documentId}, ${detail}, ${who.name}, ${who.role})`;
    return Response.json({ id }, { status: 201 });
  } catch (error) {
    logDbError("document links", error);
    return Response.json({ error: "Database unavailable." }, { status: 503 });
  }
}

export async function DELETE(request: Request) {
  await connection();
  const who = await requireMember();
  if (who instanceof Response) return who;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  try {
    const rows = (await getSql()`
      UPDATE element_document_links SET removed_at = now(), removed_by = ${who.name}
      WHERE id = ${id} AND removed_at IS NULL RETURNING id`) as unknown[];
    return rows.length ? Response.json({ ok: true }) : Response.json({ error: "Link not found." }, { status: 404 });
  } catch (error) {
    logDbError("document links", error);
    return Response.json({ error: "Database unavailable." }, { status: 503 });
  }
}
