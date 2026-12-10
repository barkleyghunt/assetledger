import { connection } from "next/server";
import { deviceUserRole, unauthorized } from "@/lib/auth/device";
import { logDbError } from "@/lib/db-error";
import { loadHistory, saveOp } from "@/lib/workflow-store";
import { phoneDetail } from "@/lib/phone-status";
import { HistoryError, type Op } from "@/app/workflow/workflow-ops";
import type { Model } from "@/app/workflow/workflow-model";

// The phone's view of the shared workflow, and its stage actions. Every change goes through
// the same saveOp as the website, with the role and name from the phone's token, so a phone
// can never do anything the website wouldn't allow that person.

// Stage actions on the element shown, nothing else. Changing the oversight plan stays on the website.
const phoneTransitions = new Set(["complete", "comment", "question", "hold", "pass"]);
function phoneAllows(element: string) {
  return (op: Op, model: Model): string | null => {
    if (!model.elements.some((e) => e.id === element)) return "Element not found.";
    if (op.op === "transition") return phoneTransitions.has(op.type) ? (op.id === element ? null : "The action doesn't match this element.") : "Do this on the website.";
    if (op.op === "decideReview") return model.reviews.some((r) => r.id === op.id && r.element === element) ? null : "That review isn't for this element.";
    if (op.op === "markRead") return null;
    return "Do this on the website.";
  };
}

function detailFor(model: Model, id: string, who: { role: "Contractor" | "Consultant" }) {
  const e = model.elements.find((x) => x.id === id);
  return e ? phoneDetail(model, e, who.role) : null;
}

async function member(request: Request) {
  try {
    return await deviceUserRole(request);
  } catch (error) {
    logDbError("device workflow", error);
    return "unavailable" as const;
  }
}

// GET /api/device/workflow?element=GY-192 — that element as the phone shows it, and the change number.
export async function GET(request: Request) {
  await connection();
  const who = await member(request);
  if (who === "unavailable") return Response.json({ error: "Server unavailable." }, { status: 503 });
  if (!who) return unauthorized();
  const id = new URL(request.url).searchParams.get("element") ?? "";
  try {
    const { model, seq } = await loadHistory();
    const element = detailFor(model, id, who);
    if (!element) return Response.json({ error: "Element not found." }, { status: 404 });
    return Response.json({ seq, me: { name: who.name, role: who.role }, element });
  } catch (error) {
    if (error instanceof HistoryError) return Response.json({ error: `${error.message} Nothing was lost; the saved history is intact. Contact the project owner.` }, { status: 500 });
    logDbError("device workflow", error);
    return Response.json({ error: "Server unavailable." }, { status: 503 });
  }
}

// POST /api/device/workflow { seq, element, op } — one stage action as the phone's owner.
// Answers with the element as it now stands (also when someone else saved first: 409).
export async function POST(request: Request) {
  const who = await member(request);
  if (who === "unavailable") return Response.json({ error: "Server unavailable." }, { status: 503 });
  if (!who) return unauthorized();
  const body = (await request.json().catch(() => null)) as { seq?: unknown; element?: unknown; op?: unknown } | null;
  if (!body) return Response.json({ error: "Body must be JSON." }, { status: 400 });
  const id = typeof body.element === "string" ? body.element : "";
  // The history is permanent, so every action needs the person's real name.
  if (!who.name) return Response.json({ error: "This phone was connected before names were recorded. Sign out of this phone and sign in again, then try again." }, { status: 403 });
  const saved = await saveOp({ userId: who.userId, name: who.name, role: who.role }, body.op, body.seq, phoneAllows(id));
  if (saved.ok) return Response.json({ seq: saved.seq, element: detailFor(saved.model, id, who) });
  const latest = saved.latest ? { seq: saved.latest.seq, element: detailFor(saved.latest.model, id, who) } : {};
  return Response.json({ error: saved.error, ...latest }, { status: saved.status });
}
