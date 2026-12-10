import { connection } from "next/server";
import { deviceUserRole, unauthorized } from "@/lib/auth/device";
import { logDbError } from "@/lib/db-error";
import { loadHistory, saveOp } from "@/lib/workflow-store";
import { phoneInbox } from "@/lib/phone-status";
import { HistoryError, type Op } from "@/app/workflow/workflow-ops";
import type { Model } from "@/app/workflow/workflow-model";
import type { Role } from "@/lib/auth/roles";

// The phone's inbox: the notifications for the phone owner's role, and marking them read.

async function member(request: Request) {
  try {
    return await deviceUserRole(request);
  } catch (error) {
    logDbError("device inbox", error);
    return "unavailable" as const;
  }
}

// Only marking this role's own notifications as read; nothing else goes through here.
function inboxAllows(role: Role) {
  return (op: Op, model: Model): string | null => {
    if (op.op !== "markRead") return "Do this on the website.";
    if (op.ids.length === 0) return "Nothing to mark as read.";
    const mine = new Set(model.notices.filter((n) => n.recipient === role).map((n) => n.id));
    return op.ids.every((id) => mine.has(id)) ? null : "That notification isn't yours.";
  };
}

// GET /api/device/inbox — { seq, unread, notices }
export async function GET(request: Request) {
  await connection();
  const who = await member(request);
  if (who === "unavailable") return Response.json({ error: "Server unavailable." }, { status: 503 });
  if (!who) return unauthorized();
  try {
    const { model, seq } = await loadHistory();
    return Response.json({ seq, ...phoneInbox(model, who.role) });
  } catch (error) {
    if (error instanceof HistoryError) return Response.json({ error: `${error.message} Nothing was lost; the saved history is intact. Contact the project owner.` }, { status: 500 });
    logDbError("device inbox", error);
    return Response.json({ error: "Server unavailable." }, { status: 503 });
  }
}

// POST /api/device/inbox { seq, ids } — marks those notifications read. Answers with the inbox
// as it now stands, also when someone else saved first (409), so the phone can simply retry.
export async function POST(request: Request) {
  const who = await member(request);
  if (who === "unavailable") return Response.json({ error: "Server unavailable." }, { status: 503 });
  if (!who) return unauthorized();
  if (!who.name) return Response.json({ error: "This phone was connected before names were recorded. Sign out of this phone and sign in again, then try again." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { seq?: unknown; ids?: unknown } | null;
  if (!body) return Response.json({ error: "Body must be JSON." }, { status: 400 });
  const saved = await saveOp({ userId: who.userId, name: who.name, role: who.role }, { op: "markRead", ids: body.ids }, body.seq, inboxAllows(who.role));
  if (saved.ok) return Response.json({ seq: saved.seq, ...phoneInbox(saved.model, who.role) });
  const latest = saved.latest ? { seq: saved.latest.seq, ...phoneInbox(saved.latest.model, who.role) } : {};
  return Response.json({ error: saved.error, ...latest }, { status: saved.status });
}
