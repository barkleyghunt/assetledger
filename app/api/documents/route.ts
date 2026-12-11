import { connection } from "next/server";
import { getSql } from "@/lib/db";
import { requireMember } from "@/lib/auth/roles";
import { logDbError } from "@/lib/db-error";
import { DocumentInputError, documentInput, markCurrent, maxDocumentBytes, mayIssue, ownsUpload, type ProjectDocument } from "@/lib/documents";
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
             uploaded_by AS "uploadedBy", role, uploaded_at AS "uploadedAt", replaces
      FROM project_documents ORDER BY uploaded_at DESC`) as ProjectDocument[];
    const documents = markCurrent(docs.map((d) => ({ ...d, uploadedAt: new Date(d.uploadedAt).toISOString() })));
    const links = element ? await sql`
      SELECT l.id, l.document_id AS "documentId", l.detail, l.added_by AS "addedBy", l.role, l.added_at AS "addedAt"
      FROM element_document_links l LEFT JOIN element_document_link_removals r ON r.link_id = l.id
      WHERE l.element_id = ${element} AND r.link_id IS NULL ORDER BY l.added_at` : [];
    return Response.json({ documents, links });
  } catch (error) {
    logDbError("documents", error);
    return Response.json({ error: "Database unavailable." }, { status: 503 });
  }
}

// POST /api/documents { id, fileName, kind, title, reference, revision, replaces? } — registers a
// document after its file has been uploaded (the file must be in storage). With replaces, it is a new
// revision of that document and supersedes it.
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
  const key = ownsUpload(who.userId, id) ? documentKey(id, input.fileName) : null;
  if (!key) return Response.json({ error: "Unknown upload, or an upload started by someone else." }, { status: 400 });
  try {
    const sql = getSql();
    const existing = (await sql`SELECT kind, reference, role FROM project_documents WHERE kind = ${input.kind} AND upper(reference) = upper(${input.reference})`) as Pick<ProjectDocument, "kind" | "reference" | "role">[];
    const refused = mayIssue(who.role, input.kind, input.reference, existing);
    if (refused) return Response.json({ error: refused }, { status: 403 });
    const replaces = typeof body.replaces === "string" && body.replaces ? body.replaces : null;
    if (replaces) {
      const old = (await sql`SELECT kind, role FROM project_documents WHERE id = ${replaces}`) as { kind: string; role: string }[];
      if (!old.length) return Response.json({ error: "The document being replaced wasn't found." }, { status: 404 });
      if (who.role === "Contractor" && old[0].role === "Consultant" && (old[0].kind === "drawing" || old[0].kind === "specification")) {
        return Response.json({ error: "The consultant issued this document. Only the consultant can upload a new revision of it." }, { status: 403 });
      }
    }
    const size = await objectSize(key);
    if (size == null) return Response.json({ error: "The file didn't arrive in storage. Try the upload again." }, { status: 409 });
    if (size > maxDocumentBytes) return Response.json({ error: "Files over 200 MB aren't accepted. Split the set into smaller PDFs." }, { status: 413 });
    const saved = (await sql`
      INSERT INTO project_documents (id, kind, title, reference, revision, file_key, file_name, size_bytes, user_id, uploaded_by, role, replaces)
      VALUES (${id}, ${input.kind}, ${input.title}, ${input.reference}, ${input.revision}, ${key}, ${input.fileName}, ${size}, ${who.userId}, ${who.name}, ${who.role}, ${replaces})
      ON CONFLICT (id) DO NOTHING RETURNING id`) as unknown[];
    if (!saved.length) return Response.json({ error: "This upload is already registered." }, { status: 409 });
    return Response.json({ id }, { status: 201 });
  } catch (error) {
    logDbError("documents", error);
    return Response.json({ error: "Database or file storage unavailable." }, { status: 503 });
  }
}
