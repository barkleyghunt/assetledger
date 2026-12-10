import { connection } from "next/server";
import { deviceUserRole, unauthorized } from "@/lib/auth/device";
import { logDbError } from "@/lib/db-error";
import { loadHistory } from "@/lib/workflow-store";
import { stages } from "@/app/workflow/workflow-model";
import { HistoryError } from "@/app/workflow/workflow-ops";
import { phoneStatus, type PhoneElement } from "@/lib/phone-status";

// GET /api/device/elements — the shared element list with each element's current stage and status.
export async function GET(request: Request) {
  // Runs per request, never at build time (the build has no database or phone to answer).
  await connection();
  let who;
  try {
    who = await deviceUserRole(request);
  } catch (error) {
    logDbError("device elements", error);
    return Response.json({ error: "Server unavailable." }, { status: 503 });
  }
  if (!who) return unauthorized();
  try {
    const { model } = await loadHistory();
    const elements: PhoneElement[] = model.elements.map((e) => ({
      id: e.id, name: e.name, location: e.location, stage: e.stage, stageName: stages[e.stage] ?? "",
      light: e.light, ...phoneStatus(e, who.role),
    }));
    return Response.json({ elements, role: who.role });
  } catch (error) {
    if (error instanceof HistoryError) {
      return Response.json({ error: `${error.message} Nothing was lost; the saved history is intact. Contact the project owner.` }, { status: 500 });
    }
    logDbError("device elements", error);
    return Response.json({ error: "Server unavailable." }, { status: 503 });
  }
}
