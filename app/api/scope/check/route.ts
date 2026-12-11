import { connection } from "next/server";
import { requireMember } from "@/lib/auth/roles";
import { logDbError } from "@/lib/db-error";
import { AiError, askAi, jsonFrom } from "@/lib/ai";
import { checkPrompt, checkSystem, parseCheck } from "@/lib/scope-ai";
import { loadHistory } from "@/lib/workflow-store";

// POST { elementId, text } — checks proposed or recorded work against the element's confirmed
// scope card. Advice only: nothing is saved or blocked; the person decides what to do next.
export async function POST(request: Request) {
  await connection();
  const who = await requireMember();
  if (who instanceof Response) return who;
  const b = (await request.json().catch(() => null)) as { elementId?: unknown; text?: unknown } | null;
  const elementId = typeof b?.elementId === "string" ? b.elementId : "";
  const text = typeof b?.text === "string" ? b.text.trim() : "";
  if (!text || text.length > 4000) return Response.json({ error: "Describe the work (up to 4,000 characters)." }, { status: 400 });
  try {
    const { model } = await loadHistory();
    const element = model.elements.find((e) => e.id === elementId);
    if (!element) return Response.json({ error: "Element not found." }, { status: 404 });
    if (element.scope?.status !== "Confirmed") return Response.json({ error: "This element has no confirmed scope yet. The consultant confirms the scope card first." }, { status: 409 });
    const answer = await askAi(who, "scope check", elementId, checkSystem, checkPrompt(element, element.scope.lines, text), 1500);
    return Response.json(parseCheck(jsonFrom(answer)));
  } catch (error) {
    if (error instanceof AiError) return Response.json({ error: error.message }, { status: error.status });
    logDbError("scope check", error);
    return Response.json({ error: "Couldn't check the work. Try again." }, { status: 503 });
  }
}
