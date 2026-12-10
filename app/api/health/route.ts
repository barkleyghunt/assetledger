import { connection } from "next/server";
import { getSql } from "@/lib/db";
import { logDbError } from "@/lib/db-error";

const requiredTables = ["audit_events", "user_roles", "workflow_ops", "device_tokens", "device_pairings", "device_login_failures", "scans", "defects"];

// Checks that the app can reach the database and that the migration has been run.
// Returns no connection details.
export async function GET() {
  // Runs per request, never at build time (the build has no database or phone to answer).
  await connection();
  try {
    const sql = getSql();
    const rows = (await sql`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = ANY(${requiredTables})`) as { table_name: string }[];
    const found = new Set(rows.map((r) => r.table_name));
    const missingTables = requiredTables.filter((t) => !found.has(t));
    if (missingTables.length) {
      return Response.json(
        { database: "connected", missingTables, fix: "Run: node --env-file=.env.local scripts/migrate.mjs" },
        { status: 503 },
      );
    }
    return Response.json({ database: "ok" });
  } catch (error) {
    logDbError("health", error);
    return Response.json({ database: "unavailable", detail: "See the npm run dev terminal for the cause." }, { status: 503 });
  }
}
