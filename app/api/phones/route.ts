import { getSql } from "@/lib/db";
import { logDbError } from "@/lib/db-error";
import { requireMember } from "@/lib/auth/roles";
import { hashToken } from "@/lib/auth/device";
import { cleanLabel, newSecret, pairingLink, pairingMinutes } from "@/lib/device-pairing";

// Signed-in web users manage their own phones here. Nobody can see or change another person's phones.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hex64 = /^[0-9a-f]{64}$/;

// GET /api/phones — your connected phones (never their tokens or hashes).
// GET /api/phones?pairing=<id> — whether that connect code of yours has been used yet.
export async function GET(request: Request) {
  const who = await requireMember();
  if (who instanceof Response) return who;
  const pairing = new URL(request.url).searchParams.get("pairing");
  try {
    const sql = getSql();
    if (pairing !== null) {
      if (!hex64.test(pairing)) return Response.json({ error: "Unknown code." }, { status: 400 });
      const [row] = (await sql`
        SELECT used_at IS NOT NULL AS used, expires_at < now() AS expired
        FROM device_pairings WHERE code_hash = ${pairing} AND user_id = ${who.userId}`) as { used: boolean; expired: boolean }[];
      if (!row) return Response.json({ error: "Unknown code." }, { status: 404 });
      return Response.json(row);
    }
    const phones = await sql`
      SELECT id, label, created_at AS "connectedAt", revoked_at AS "disconnectedAt"
      FROM device_tokens WHERE user_id = ${who.userId} ORDER BY created_at DESC`;
    return Response.json({ phones });
  } catch (error) {
    logDbError("phones list", error);
    return Response.json({ error: "Database unavailable." }, { status: 503 });
  }
}

// POST /api/phones { label } — a one-time code, valid 10 minutes, shown as a QR on the Phones page.
export async function POST(request: Request) {
  const who = await requireMember();
  if (who instanceof Response) return who;
  const body = (await request.json().catch(() => null)) as { label?: unknown } | null;
  const label = cleanLabel(body?.label);
  if (!label) return Response.json({ error: "Give the phone a name (up to 60 characters)." }, { status: 400 });
  const code = newSecret();
  const pairing = hashToken(code);
  const server = new URL(request.url).origin;
  try {
    const sql = getSql();
    // Old codes are no use to anyone; clear them out as new ones are made.
    await sql`DELETE FROM device_pairings WHERE expires_at < now() - interval '1 day'`;
    const [row] = (await sql`
      INSERT INTO device_pairings (code_hash, user_id, label, expires_at, user_name)
      VALUES (${pairing}, ${who.userId}, ${label}, now() + make_interval(mins => ${pairingMinutes}), ${who.name.trim().slice(0, 120)})
      RETURNING expires_at AS "expiresAt"`) as { expiresAt: string }[];
    return Response.json({ link: pairingLink(server, code), pairing, server, expiresAt: row.expiresAt }, { status: 201 });
  } catch (error) {
    logDbError("phones pair", error);
    return Response.json({ error: "Database unavailable." }, { status: 503 });
  }
}

// DELETE /api/phones { id } — disconnect one of your phones. It stops working at its next request.
// DELETE /api/phones { pairing } — cancel one of your connect codes that hasn't been used.
export async function DELETE(request: Request) {
  const who = await requireMember();
  if (who instanceof Response) return who;
  const body = (await request.json().catch(() => null)) as { id?: unknown; pairing?: unknown } | null;
  try {
    const sql = getSql();
    if (typeof body?.pairing === "string" && hex64.test(body.pairing)) {
      await sql`
        UPDATE device_pairings SET expires_at = now()
        WHERE code_hash = ${body.pairing} AND user_id = ${who.userId} AND used_at IS NULL AND expires_at > now()`;
      return Response.json({ ok: true });
    }
    const id = typeof body?.id === "string" && uuid.test(body.id) ? body.id : null;
    if (!id) return Response.json({ error: "Unknown phone." }, { status: 400 });
    const rows = await sql`
      UPDATE device_tokens SET revoked_at = now()
      WHERE id = ${id} AND user_id = ${who.userId} AND revoked_at IS NULL
      RETURNING label`;
    if (rows.length === 0) return Response.json({ error: "Phone not found or already disconnected." }, { status: 404 });
    return Response.json({ ok: true });
  } catch (error) {
    logDbError("phones disconnect", error);
    return Response.json({ error: "Database unavailable." }, { status: 503 });
  }
}
