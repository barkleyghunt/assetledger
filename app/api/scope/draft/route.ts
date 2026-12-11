import { connection } from "next/server";
import { getSql } from "@/lib/db";
import { requireMember } from "@/lib/auth/roles";
import { logDbError } from "@/lib/db-error";
import { AiError, askAi, jsonFrom } from "@/lib/ai";
import { documentText } from "@/lib/doc-text";
import { draftPrompt, draftSystem, parseDraft, type Source } from "@/lib/scope-ai";
import { loadHistory } from "@/lib/workflow-store";

// POST { elementId } — AI drafts a scope card from the sheets and spec sections linked to the
// element. Nothing is saved: the person reviews and edits it, then saves it as a draft.
export async function POST(request: Request) {
  await connection();
  const who = await requireMember();
  if (who instanceof Response) return who;
  const b = (await request.json().catch(() => null)) as { elementId?: unknown } | null;
  const elementId = typeof b?.elementId === "string" ? b.elementId : "";
  try {
    const { model } = await loadHistory();
    const element = model.elements.find((e) => e.id === elementId);
    if (!element) return Response.json({ error: "Element not found." }, { status: 404 });
    const links = (await getSql()`
      SELECT l.document_id AS "documentId", l.detail FROM element_document_links l LEFT JOIN element_document_link_removals r ON r.link_id = l.id
      WHERE l.element_id = ${elementId} AND r.link_id IS NULL ORDER BY l.added_at`) as { documentId: string; detail: string }[];
    if (!links.length) return Response.json({ error: "Link this element's sheets and spec sections first (Drawings and specifications, on the element)." }, { status: 409 });
    // Share one budget of text across the linked documents.
    const each = Math.floor(160_000 / links.length);
    const sources: Source[] = [];
    let truncated = false;
    for (const l of links.slice(0, 8)) {
      const d = await documentText(l.documentId, each);
      truncated ||= d.truncated;
      sources.push({ title: d.title, detail: l.detail, text: d.text });
    }
    if (sources.every((s) => !s.text.trim())) return Response.json({ error: "The linked documents have no readable text (scans or images). Write the scope by hand." }, { status: 422 });
    const answer = await askAi(who, "scope draft", elementId, draftSystem, draftPrompt(element, sources));
    const draft = parseDraft(jsonFrom(answer));
    return Response.json({ ...draft, sources: sources.map((s) => s.title), truncated });
  } catch (error) {
    if (error instanceof AiError) return Response.json({ error: error.message }, { status: error.status });
    logDbError("scope draft", error);
    return Response.json({ error: "Couldn't prepare the draft. Try again." }, { status: 503 });
  }
}
