import { getSql } from "@/lib/db";
import { logDbError } from "@/lib/db-error";
import { requireMember, type Member } from "@/lib/auth/roles";
import { HistoryError } from "@/app/workflow/workflow-ops";
import { loadHistory, saveOp } from "@/lib/workflow-store";

// A database outage and unreadable history are different problems; say which one it is.
function loadFailed(error: unknown): Response {
  if (error instanceof HistoryError) return Response.json({ error: `${error.message} Nothing was lost; the saved history is intact. Contact the project owner.` }, { status: 500 });
  logDbError("workflow load", error);
  return Response.json({ error: "Database unavailable." }, { status: 503 });
}

const me = (who: Member) => ({ name: who.name, role: who.role });

// GET /api/workflow — the shared workflow state, plus who is signed in.
export async function GET() {
  const who = await requireMember();
  if (who instanceof Response) return who;
  try {
    return Response.json({ ...(await loadHistory()), me: me(who) });
  } catch (error) {
    return loadFailed(error);
  }
}

// POST /api/workflow — { seq, op }. Applies one change as the signed-in person and role.
// seq is the last change the browser has seen; if someone else saved first, the change is
// refused with 409 and the browser reloads, so nobody acts on out-of-date information.
export async function POST(request: Request) {
  const who = await requireMember();
  if (who instanceof Response) return who;
  let body: { seq?: unknown; op?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Body must be JSON." }, { status: 400 });
  }
  // A flag must be on the key plan or an area that exists on the project map.
  const op = body?.op as { op?: unknown; on?: unknown } | null;
  if (op?.op === "raiseFlag" && typeof op.on === "string" && op.on.toUpperCase() !== "PLAN") {
    try {
      const found = (await getSql()`SELECT 1 FROM project_areas WHERE code = ${op.on.toUpperCase()}`) as unknown[];
      if (!found.length) return Response.json({ error: `There is no area ${op.on.toUpperCase()} on the project map.` }, { status: 422 });
    } catch (error) {
      logDbError("workflow", error);
      return Response.json({ error: "Database unavailable." }, { status: 503 });
    }
  }
  const saved = await saveOp(who, body?.op, body?.seq);
  if (saved.ok) return Response.json({ model: saved.model, seq: saved.seq, me: me(who) });
  return Response.json({ error: saved.error, ...(saved.latest ?? {}), ...(saved.status === 409 ? { me: me(who) } : {}) }, { status: saved.status });
}
