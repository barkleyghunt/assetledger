import { randomUUID } from "node:crypto";
import { connection } from "next/server";
import { getSql } from "@/lib/db";
import { requireMember } from "@/lib/auth/roles";
import { logDbError } from "@/lib/db-error";
import { DocumentInputError, linkDetail, markCurrent, type ProjectDocument } from "@/lib/documents";

// Links between an element and the sheets or spec sections that apply to it. Append-only:
// POST { elementId, documentId, detail } adds a link; DELETE ?id=… records its removal.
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
    const doc = (await sql`SELECT id, kind, reference, uploaded_at AS "uploadedAt" FROM project_documents WHERE id = ${documentId}`) as Pick<ProjectDocument, "id" | "kind" | "reference" | "uploadedAt">[];
    if (!doc.length) return Response.json({ error: "Document not found." }, { status: 404 });
    // Only the current revision can be linked.
    const same = (await sql`SELECT id, kind, reference, uploaded_at AS "uploadedAt" FROM project_documents WHERE kind = ${doc[0].kind} AND upper(reference) = upper(${doc[0].reference})`) as Pick<ProjectDocument, "id" | "kind" | "reference" | "uploadedAt">[];
    const norm = (d: Pick<ProjectDocument, "id" | "kind" | "reference" | "uploadedAt">) => ({ ...d, uploadedAt: new Date(d.uploadedAt).toISOString() });
    if (doc[0].reference && !markCurrent(same.map(norm)).find((d) => d.id === documentId)?.current) return Response.json({ error: "That revision is superseded. Link the current one." }, { status: 409 });
    const active = (await sql`
      SELECT 1 FROM element_document_links l LEFT JOIN element_document_link_removals r ON r.link_id = l.id
      WHERE l.element_id = ${elementId} AND l.document_id = ${documentId} AND l.detail = ${detail} AND r.link_id IS NULL`) as unknown[];
    if (active.length) return Response.json({ error: "Already linked." }, { status: 409 });
    const id = randomUUID();
    await sql`INSERT INTO element_document_links (id, element_id, document_id, detail, user_id, added_by, role) VALUES (${id}, ${elementId}, ${documentId}, ${detail}, ${who.userId}, ${who.name}, ${who.role})`;
    return Response.json({ id }, { status: 201 });
  } catch (error) {
    logDbError("document links", error);
    return Response.json({ error: "Database unavailable." }, { status: 503 });
  }
}

// A consultant can remove any link; a contractor only links added by a contractor.
export async function DELETE(request: Request) {
  await connection();
  const who = await requireMember();
  if (who instanceof Response) return who;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  try {
    const sql = getSql();
    const rows = (await sql`
      SELECT l.role, r.link_id AS "removed" FROM element_document_links l LEFT JOIN element_document_link_removals r ON r.link_id = l.id
      WHERE l.id = ${id}`) as { role: string; removed: string | null }[];
    if (!rows.length || rows[0].removed) return Response.json({ error: "Link not found." }, { status: 404 });
    if (who.role === "Contractor" && rows[0].role === "Consultant") return Response.json({ error: "The consultant added this link. Ask them to remove it." }, { status: 403 });
    await sql`INSERT INTO element_document_link_removals (link_id, user_id, removed_by, role) VALUES (${id}, ${who.userId}, ${who.name}, ${who.role}) ON CONFLICT (link_id) DO NOTHING`;
    return Response.json({ ok: true });
  } catch (error) {
    logDbError("document links", error);
    return Response.json({ error: "Database unavailable." }, { status: 503 });
  }
}
