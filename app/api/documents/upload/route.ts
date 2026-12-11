import { randomUUID } from "node:crypto";
import { connection } from "next/server";
import { requireMember } from "@/lib/auth/roles";
import { uploadId } from "@/lib/documents";
import { documentKey, r2Configured, signedUploadUrl } from "@/lib/r2";

// POST /api/documents/upload { fileName } — a 1-hour signed link to upload one document
// straight to file storage. Nothing is registered until /api/documents confirms the upload.
export async function POST(request: Request) {
  await connection();
  const who = await requireMember();
  if (who instanceof Response) return who;
  if (!r2Configured()) return Response.json({ error: "File storage is not set up." }, { status: 503 });
  const body = (await request.json().catch(() => null)) as { fileName?: unknown } | null;
  const id = uploadId(who.userId, randomUUID());
  const key = typeof body?.fileName === "string" ? documentKey(id, body.fileName) : null;
  if (!key) return Response.json({ error: "Upload a PDF, JPG, PNG, Word (.docx) or Excel (.xlsx) file." }, { status: 400 });
  return Response.json({ id, url: await signedUploadUrl(key) });
}
