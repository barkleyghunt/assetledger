import { getSql } from "@/lib/db";
import { logDbError } from "@/lib/db-error";
import { hashToken } from "@/lib/auth/device";
import { newSecret } from "@/lib/device-pairing";

// POST /api/device/pair { code } — the phone swaps a one-time QR code for its own device token.
// One statement marks the code used and creates the token, so a code can never be used twice.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { code?: unknown } | null;
  const code = typeof body?.code === "string" && /^[A-Za-z0-9_-]{32,128}$/.test(body.code) ? body.code : null;
  if (!code) return Response.json({ error: "That QR code is not from Asset Ledger." }, { status: 400 });
  const token = newSecret();
  try {
    const rows = (await getSql()`
      WITH used AS (
        UPDATE device_pairings SET used_at = now()
        WHERE code_hash = ${hashToken(code)} AND used_at IS NULL AND expires_at > now()
        RETURNING user_id, label, user_name
      )
      INSERT INTO device_tokens (token_hash, user_id, label, user_name)
      SELECT ${hashToken(token)}, user_id, label, user_name FROM used
      RETURNING label, (SELECT role FROM user_roles r WHERE r.user_id = device_tokens.user_id) AS role`) as { label: string; role: string }[];
    if (rows.length === 0) {
      return Response.json({ error: "This code has expired or was already used. Make a new one on the website." }, { status: 410 });
    }
    return Response.json({ token, label: rows[0].label, role: rows[0].role }, { status: 201 });
  } catch (error) {
    logDbError("device pair", error);
    return Response.json({ error: "Server unavailable." }, { status: 503 });
  }
}
