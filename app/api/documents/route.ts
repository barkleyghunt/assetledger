import { connection } from "next/server";
import { getSql } from "@/lib/db";
import { requireMember } from "@/lib/auth/roles";
import { logDbError } from "@/lib/db-error";
import { DocumentInputError, documentInput, markCurrent, maxDocumentBytes, type ProjectDocument } from "@/lib/documents";
import { documentKey, objectSize } from "@/lib/r2";

// The project documents register (drawings, specs, reports), for signed-in members.
// GET /api/documents[?element=ID] — all documents, newest first, with which revision is current;
// with element, also that element's links to sheets and sections.
export async function GET(request: Request) {
  await connection();
  const who = await requireMember();
  if (who instanceof Response) return who;
  const element = new URL(request.url).searchParams.get("element")?.trim() ?? "";
  try {
    const sql = getSql();
    const docs = (await sql`
      SELECT id, kind, title, reference, revision, file_name AS "fileName", size_bytes::float8 AS "sizeBytes",
             uploaded_by AS "uploadedBy", role, uploaded_at AS "uploadedAt"
      FROM project_documents ORDER BY uploaded_at DESC`) as ProjectDocument[];
    const documents = markCurrent(docs.map((d) => ({ ...d, uploadedAt: new Date(d.uploadedAt).toISOString() })));
    const links = element ? await sql`
      SELECT id, document_id AS "documentId", detail, added_by AS "addedBy", role, added_at AS "addedAt"
      FROM element_document_links WHERE element_id = ${element} AND removed_at IS NULL ORDER BY added_at` : [];
    return Response.json({ documents, links });
  } catch (error) {
    logDbError("documents", error);
    return Response.json({ error: "Database unavailable." }, { status: 503 });
  }
}

// POST /api/documents { id, fileName, kind, title, reference, revision } — registers a document
// after its file has been uploaded (the file must be in storage).
export async function POST(request: Request) {
  await connection();
  const who = await requireMember();
  if (who instanceof Response) return who;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return Response.json({ error: "Body must be JSON." }, { status: 400 });
  let input: ReturnType<typeof documentInput>;
  try {
    input = documentInput(body);
  } catch (error) {
    if (error instanceof DocumentInputError) return Response.json({ error: error.message }, { status: 400 });
    throw error;
  }
  const id = typeof body.id === "string" ? body.id : "";
  const key = documentKey(id, input.fileName);
  if (!key) return Response.json({ error: "Unknown upload." }, { status: 400 });
  try {
    const size = await objectSize(key);
    if (size == null) return Response.json({ error: "The file didn't arrive in storage. Try the upload again." }, { status: 409 });
    if (size > maxDocumentBytes) return Response.json({ error: "Files over 200 MB aren't accepted. Split the set into smaller PDFs." }, { status: 413 });
    await getSql()`
      INSERT INTO project_documents (id, kind, title, reference, revision, file_key, file_name, size_bytes, user_id, uploaded_by, role)
      VALUES (${id}, ${input.kind}, ${input.title}, ${input.reference}, ${input.revision}, ${key}, ${input.fileName}, ${size}, ${who.userId}, ${who.name}, ${who.role})
      ON CONFLICT (id) DO NOTHING`;
    return Response.json({ id }, { status: 201 });
  } catch (error) {
    logDbError("documents", error);
    return Response.json({ error: "Database or file storage unavailable." }, { status: 503 });
  }
}
