import { getSql } from "@/lib/db";
import { logDbError } from "@/lib/db-error";
import { hashToken } from "@/lib/auth/device";
import { cleanLabel, newSecret } from "@/lib/device-pairing";

// POST /api/device/login { email, password, device } — the phone signs in with the same
// email and password as the website, and gets its own device token back. The password is
// checked by Neon Auth exactly as the website's sign-in does; this server never stores it.
// The phone keeps only the token, so the password is not saved on the phone.
const maxFailures = 5; // per email, within the window below
const windowMinutes = 15;

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { email?: unknown; password?: unknown; device?: unknown } | null;
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!email || !password) return Response.json({ error: "Enter your email and password." }, { status: 400 });
  if (email.length > 254 || password.length > 128) return Response.json({ error: "Email or password is too long." }, { status: 400 });
  const device = cleanLabel(body?.device) ?? "Phone";
  const base = process.env.NEON_AUTH_BASE_URL?.trim();
  if (!base) return Response.json({ error: "Sign-in is not set up on the server." }, { status: 503 });
  const emailHash = hashToken(email);
  const sql = getSql();

  try {
    const [{ n }] = (await sql`
      SELECT count(*)::int AS n FROM device_login_failures
      WHERE email_hash = ${emailHash}::text AND at > now() - make_interval(mins => ${windowMinutes}::int)`) as { n: number }[];
    if (n >= maxFailures) {
      return Response.json({ error: `Too many wrong passwords. Try again in ${windowMinutes} minutes, or reset your password on the website.` }, { status: 429 });
    }
  } catch (error) {
    logDbError("device login throttle", error);
    return Response.json({ error: "Server unavailable." }, { status: 503 });
  }

  let userId: string;
  let userName = "";
  try {
    // Neon Auth only accepts sign-ins from trusted addresses, so this names the app's own address.
    const res = await fetch(`${base.replace(/\/+$/, "")}/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: new URL(request.url).origin },
      body: JSON.stringify({ email, password }),
    });
    const data = (await res.json().catch(() => ({}))) as { user?: { id?: unknown; name?: unknown; email?: unknown }; message?: unknown; code?: unknown };
    const message = typeof data.message === "string" ? data.message : "";
    if (!res.ok || typeof data.user?.id !== "string") {
      if (res.status === 401 || (res.status === 400 && /invalid|incorrect|password/i.test(message))) {
        await sql`
          WITH old AS (DELETE FROM device_login_failures WHERE at < now() - interval '1 day')
          INSERT INTO device_login_failures (email_hash) VALUES (${emailHash}::text)`;
        return Response.json({ error: "Email or password is incorrect." }, { status: 401 });
      }
      if (res.status === 403 && /verif/i.test(message)) {
        return Response.json({ error: "Verify your email first, using the link Asset Ledger sent you." }, { status: 403 });
      }
      if (res.status === 429) return Response.json({ error: "Too many tries. Wait a minute and try again." }, { status: 429 });
      console.error(`[auth] phone sign-in: Neon Auth answered ${res.status}${message ? `: ${message}` : ""}`);
      return Response.json({ error: "Sign-in is unavailable right now." }, { status: 503 });
    }
    userId = data.user.id;
    // Same as the website: the person's name, or their email if no name is set.
    const named = typeof data.user.name === "string" ? data.user.name.trim() : "";
    const mail = typeof data.user.email === "string" ? data.user.email.trim() : "";
    userName = (named || mail).slice(0, 120);
  } catch (error) {
    console.error(`[auth] phone sign-in: ${error instanceof Error ? error.message : String(error)}`);
    return Response.json({ error: "Sign-in is unavailable right now." }, { status: 503 });
  }

  const token = newSecret();
  try {
    // One token per phone name: signing in again on the same phone replaces its old token.
    // Only accounts with an Asset Ledger role get a token.
    const rows = (await sql`
      WITH member AS (SELECT user_id, role FROM user_roles WHERE user_id = ${userId}::text),
      replaced AS (
        UPDATE device_tokens SET revoked_at = now()
        WHERE user_id IN (SELECT user_id FROM member) AND label = ${device}::text AND revoked_at IS NULL
      )
      INSERT INTO device_tokens (token_hash, user_id, label, user_name)
      SELECT ${hashToken(token)}::text, user_id, ${device}::text, NULLIF(${userName}::text, '') FROM member
      RETURNING (SELECT role FROM member) AS role`) as { role: string }[];
    if (rows.length === 0) {
      return Response.json({ error: "Your account has no Asset Ledger role yet. Ask the project owner to add one." }, { status: 403 });
    }
    return Response.json({ token, role: rows[0].role, label: device }, { status: 201 });
  } catch (error) {
    logDbError("device login", error);
    return Response.json({ error: "Server unavailable." }, { status: 503 });
  }
}
