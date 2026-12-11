import { connection } from "next/server";
import { getSql } from "@/lib/db";
import { requireMember } from "@/lib/auth/roles";
import { logDbError } from "@/lib/db-error";
import { aiKeySet, aiModel, aiSettings, spentThisMonth } from "@/lib/ai";

// The project's AI switch and monthly budget.
// GET → { keySet, model, settings: { enabled, monthlyCapUsd, enabledBy }, spentUsd }
// POST { enabled, monthlyCapUsd } — a contractor can't change what the consultant set.
export async function GET() {
  await connection();
  const who = await requireMember();
  if (who instanceof Response) return who;
  try {
    return Response.json({ keySet: aiKeySet(), model: aiModel, settings: await aiSettings(), spentUsd: await spentThisMonth() });
  } catch (error) {
    logDbError("ai settings", error);
    return Response.json({ error: "Database unavailable." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  await connection();
  const who = await requireMember();
  if (who instanceof Response) return who;
  const b = (await request.json().catch(() => null)) as { enabled?: unknown; monthlyCapUsd?: unknown } | null;
  const cap = Number(b?.monthlyCapUsd);
  if (typeof b?.enabled !== "boolean" || !Number.isFinite(cap) || cap < 0 || cap > 10000) return Response.json({ error: "Give on/off and a monthly budget between US$0 and US$10,000." }, { status: 400 });
  try {
    const now = await aiSettings();
    if (who.role === "Contractor" && now.enabledRole === "Consultant") return Response.json({ error: "The consultant set the AI settings. Ask them to change them." }, { status: 403 });
    const value = { enabled: b.enabled, monthlyCapUsd: Math.round(cap * 100) / 100, enabledBy: who.name, enabledRole: who.role };
    await getSql()`
      INSERT INTO project_settings (key, value, updated_by, role) VALUES ('ai', ${JSON.stringify(value)}::jsonb, ${who.name}, ${who.role})
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, role = EXCLUDED.role, updated_at = now()`;
    return Response.json({ settings: value });
  } catch (error) {
    logDbError("ai settings", error);
    return Response.json({ error: "Database unavailable." }, { status: 503 });
  }
}
