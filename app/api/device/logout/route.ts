import { getSql } from "@/lib/db";
import { logDbError } from "@/lib/db-error";
import { hashToken } from "@/lib/auth/device";

// POST /api/device/logout — the phone's own token stops working. Called when someone signs
// out on the phone. An unknown or already revoked token is not an error.
export async function POST(request: Request) {
  const match = /^Bearer\s+([A-Za-z0-9_-]{32,128})$/.exec((request.headers.get("authorization") ?? "").trim());
  if (!match) return Response.json({ ok: true });
  try {
    await getSql()`UPDATE device_tokens SET revoked_at = now() WHERE token_hash = ${hashToken(match[1])}::text AND revoked_at IS NULL`;
    return Response.json({ ok: true });
  } catch (error) {
    logDbError("device logout", error);
    return Response.json({ error: "Server unavailable." }, { status: 503 });
  }
}
