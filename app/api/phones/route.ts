import { getSql } from "@/lib/db";
import { logDbError } from "@/lib/db-error";
import { requireMember } from "@/lib/auth/roles";
import { hashToken } from "@/lib/auth/device";
import { cleanLabel, newSecret, pairingLink, pairingMinutes } from "@/lib/device-pairing";

// Signed-in web users manage their own phones here. Nobody can see or change another person's phones.

// GET /api/phones — your connected phones (never their tokens).
export async function GET() {
  const who = await requireMember();
  if (who instanceof Response) return who;
  try {
    const phones = await getSql()`
      SELECT token_hash AS id, label, created_at AS "connectedAt", revoked_at AS "disconnectedAt"
      FROM device_tokens WHERE user_id = ${who.userId} ORDER BY created_at DESC`;
    return Response.json({ phones });
  } catch (error) {
    logDbError("phones list", error);
    return Response.json({ error: "Database unavailable." }, { status: 503 });
  }
}

// POST /api/phones { label } — a one-time code, valid 10 minutes, shown as a QR on this page.
export async function POST(request: Request) {
  const who = await requireMember();
  if (who instanceof Response) return who;
  const body = (await request.json().catch(() => null)) as { label?: unknown } | null;
  const label = cleanLabel(body?.label);
  if (!label) return Response.json({ error: "Give the phone a name (up to 60 characters)." }, { status: 400 });
  const code = newSecret();
  const server = new URL(request.url).origin;
  try {
    const [row] = (await getSql()`
      INSERT INTO device_pairings (code_hash, user_id, label, expires_at)
      VALUES (${hashToken(code)}, ${who.userId}, ${label}, now() + make_interval(mins => ${pairingMinutes}))
      RETURNING expires_at AS "expiresAt"`) as { expiresAt: string }[];
    return Response.json({ link: pairingLink(server, code), server, expiresAt: row.expiresAt }, { status: 201 });
  } catch (error) {
    logDbError("phones pair", error);
    return Response.json({ error: "Database unavailable." }, { status: 503 });
  }
}

// DELETE /api/phones { id } — disconnect one of your phones. It stops working at its next request.
export async function DELETE(request: Request) {
  const who = await requireMember();
  if (who instanceof Response) return who;
  const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
  const id = typeof body?.id === "string" && /^[0-9a-f]{64}$/.test(body.id) ? body.id : null;
  if (!id) return Response.json({ error: "Unknown phone." }, { status: 400 });
  try {
    const rows = await getSql()`
      UPDATE device_tokens SET revoked_at = now()
      WHERE token_hash = ${id} AND user_id = ${who.userId} AND revoked_at IS NULL
      RETURNING label`;
    if (rows.length === 0) return Response.json({ error: "Phone not found or already disconnected." }, { status: 404 });
    return Response.json({ ok: true });
  } catch (error) {
    logDbError("phones disconnect", error);
    return Response.json({ error: "Database unavailable." }, { status: 503 });
  }
}
