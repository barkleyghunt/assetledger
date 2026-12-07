import { getSql } from "@/lib/db";
import type { Member } from "@/lib/auth/roles";
import { replayLegacy, type Op, type StoredOp } from "@/app/workflow/workflow-ops";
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

