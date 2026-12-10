import { getSql } from "@/lib/db";
import type { Member } from "@/lib/auth/roles";
import { applyOp, HistoryError, parseOp, replayLegacy, type Op, type StoredOp } from "@/app/workflow/workflow-ops";
import { logDbError } from "@/lib/db-error";
import { createModel, type Model } from "@/app/workflow/workflow-model";

// Server-only. Shared by the web workflow API and the phone API.
type Row = { seq: number; role: Member["role"]; user_name: string; op: Op; at: string };

// The current state is the one saved with the latest change. It is not recomputed, so
// changing the rules or the starting data later cannot break what is already recorded.
export async function loadHistory(): Promise<{ model: Model; seq: number }> {
  const sql = getSql();
  const latest = (await sql`SELECT seq, state FROM workflow_ops ORDER BY seq DESC LIMIT 1`) as { seq: number; state: Model | null }[];
  if (latest.length === 0) return { model: createModel(), seq: 0 };
  if (latest[0].state) return { model: latest[0].state, seq: latest[0].seq };
  // Rows saved before the state column existed: rebuild once by replaying them.
  const rows = (await sql`SELECT seq, role, user_name, op, at FROM workflow_ops ORDER BY seq`) as Row[];
  const history: StoredOp[] = rows.map((r) => ({ role: r.role, by: r.user_name, at: r.at, op: r.op }));
  return { model: replayLegacy(history), seq: latest[0].seq };
}

export type Saved =
  | { ok: true; model: Model; seq: number }
  | { ok: false; status: 400 | 409 | 422 | 500 | 503; error: string; latest?: { model: Model; seq: number } | null };

// Applies one change as the given person and saves it, with the workflow's own rules.
// Shared by the website and the phone, so both are held to exactly the same rules.
// seqSeen is the last change the caller has seen; if someone else saved first, the change
// is refused (409) with the latest state, so nobody acts on out-of-date information.
export async function saveOp(who: Member, opInput: unknown, seqSeen: unknown, allow?: (op: Op, model: Model) => string | null): Promise<Saved> {
  let op: Op;
  try {
    op = parseOp(opInput);
  } catch (error) {
    return { ok: false, status: 400, error: (error as Error).message };
  }
  let current: { model: Model; seq: number };
  try {
    current = await loadHistory();
  } catch (error) {
    if (error instanceof HistoryError) return { ok: false, status: 500, error: `${error.message} Nothing was lost; the saved history is intact. Contact the project owner.` };
    logDbError("workflow load", error);
    return { ok: false, status: 503, error: "Database unavailable." };
  }
  const refused = allow?.(op, current.model);
  if (refused) return { ok: false, status: 422, error: refused };
  if (seqSeen !== current.seq) {
    return { ok: false, status: 409, error: "Someone else updated the workflow. The latest version is now shown; please check it and try again.", latest: current };
  }
  const at = new Date().toISOString();
  let model: Model;
  try {
    model = applyOp(current.model, op, { role: who.role, by: who.name, at });
  } catch (error) {
    return { ok: false, status: 422, error: (error as Error).message };
  }
  const seq = current.seq + 1;
  try {
    await getSql()`
      INSERT INTO workflow_ops (seq, user_id, user_name, role, op, at, state)
      VALUES (${seq}, ${who.userId}, ${who.name}, ${who.role}, ${JSON.stringify(op)}::jsonb, ${at}, ${JSON.stringify(model)}::jsonb)`;
  } catch (error) {
    // 23505 = unique violation: another change took this seq a moment earlier.
    if ((error as { code?: string }).code === "23505") {
      const latest = await loadHistory().catch(() => null);
      return { ok: false, status: 409, error: "Someone else updated the workflow at the same moment. Please try again.", latest };
    }
    logDbError("workflow save", error);
    return { ok: false, status: 503, error: "Database unavailable." };
  }
  return { ok: true, model, seq };
}
