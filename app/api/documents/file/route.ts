import { connection } from "next/server";
import { getSql } from "@/lib/db";
import { requireMember } from "@/lib/auth/roles";
import { logDbError } from "@/lib/db-error";
import { documentTypes, signedDownloadUrl } from "@/lib/r2";

// GET /api/documents/file?id=… — opens a document (sends the browser to a 15-minute link).
export async function GET(request: Request) {
  await connection();
  const who = await requireMember();
  if (who instanceof Response) return who;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  try {
    const rows = (await getSql()`SELECT file_key AS "key" FROM project_documents WHERE id = ${id}`) as { key: string }[];
    if (!rows.length) return Response.json({ error: "Document not found." }, { status: 404 });
    const ext = rows[0].key.split(".").pop() ?? "";
    return Response.redirect(await signedDownloadUrl(rows[0].key, documentTypes[ext]), 302);
  } catch (error) {
    logDbError("documents", error);
    return Response.json({ error: "Database or file storage unavailable." }, { status: 503 });
  }
}
