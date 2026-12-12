import { connection } from "next/server";
import { getSql } from "@/lib/db";
import { requireMember } from "@/lib/auth/roles";
import { logDbError } from "@/lib/db-error";
import { similarGroups, type Link } from "@/lib/similar";
import { loadHistory } from "@/lib/workflow-store";

// GET ?elementId=… — elements that probably share this element's scope card, in groups
// (same detail, same sheet, same area, same type), for "Copy to similar elements".
export async function GET(request: Request) {
  await connection();
  const who = await requireMember();
  if (who instanceof Response) return who;
  const elementId = new URL(request.url).searchParams.get("elementId") ?? "";
  if (!elementId || elementId.length > 40) return Response.json({ error: "Choose an element." }, { status: 400 });
  try {
    const { model } = await loadHistory();
    if (!model.elements.some((e) => e.id === elementId)) return Response.json({ error: "Element not found." }, { status: 404 });
    const sql = getSql();
    const links = (await sql`
      SELECT l.element_id AS "elementId", d.reference, l.detail
      FROM element_document_links l JOIN project_documents d ON d.id = l.document_id
      LEFT JOIN element_document_link_removals r ON r.link_id = l.id
      WHERE r.link_id IS NULL`) as Link[];
    const positions = (await sql`SELECT element_id AS "elementId", area_code AS "area" FROM element_positions`) as { elementId: string; area: string }[];
    return Response.json({ groups: similarGroups(elementId, model.elements.map((e) => e.id), links, positions) });
  } catch (error) {
    logDbError("similar elements", error);
    return Response.json({ error: "Database unavailable." }, { status: 503 });
  }
}
