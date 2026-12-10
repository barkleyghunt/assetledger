import { getSql } from "@/lib/db";
import { logDbError } from "@/lib/db-error";
import { hashToken } from "@/lib/auth/device";
import { cleanLabel, newSecret } from "@/lib/device-pairing";

// POST /api/device/login { email, password, device } — the phone signs in with the same
// email and password as the website, and gets its own device token back. The password is
// checked by Neon Auth exactly as the website's sign-in does; this server never stores it.
// The phone keeps only the token, so the password is not saved on the phone.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { email?: unknown; password?: unknown; device?: unknown } | null;
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!email || !password || email.length > 254 || password.length > 128) {
    return Response.json({ error: "Enter your email and password." }, { status: 400 });
  }
  const device = cleanLabel(body?.device) ?? "Phone";
  const base = process.env.NEON_AUTH_BASE_URL?.trim();
  if (!base) return Response.json({ error: "Sign-in is not set up on the server." }, { status: 503 });

  let userId: string;
  try {
    // Neon Auth only accepts sign-ins from trusted addresses, so this names the app's own address.
    const res = await fetch(`${base.replace(/\/+$/, "")}/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: new URL(request.url).origin },
      body: JSON.stringify({ email, password }),
    });
    const data = (await res.json().catch(() => ({}))) as { user?: { id?: unknown }; message?: unknown };
    if (!res.ok || typeof data.user?.id !== "string") {
      if (res.status === 401 || res.status === 400) return Response.json({ error: "Email or password is incorrect." }, { status: 401 });
      if (res.status === 429) return Response.json({ error: "Too many tries. Wait a minute and try again." }, { status: 429 });
      console.error(`[auth] phone sign-in: Neon Auth answered ${res.status}${typeof data.message === "string" ? `: ${data.message}` : ""}`);
      return Response.json({ error: "Sign-in is unavailable right now." }, { status: 503 });
    }
    userId = data.user.id;
  } catch (error) {
    console.error(`[auth] phone sign-in: ${error instanceof Error ? error.message : String(error)}`);
    return Response.json({ error: "Sign-in is unavailable right now." }, { status: 503 });
  }

  const token = newSecret();
  try {
    // Only accounts with an Asset Ledger role get a phone token.
    const rows = (await getSql()`
      INSERT INTO device_tokens (token_hash, user_id, label)
      SELECT ${hashToken(token)}, user_id, ${device} FROM user_roles WHERE user_id = ${userId}
      RETURNING (SELECT role FROM user_roles r WHERE r.user_id = device_tokens.user_id) AS role`) as { role: string }[];
    if (rows.length === 0) {
      return Response.json({ error: "Your account has no Asset Ledger role yet. Ask the project owner to add one." }, { status: 403 });
    }
    return Response.json({ token, role: rows[0].role, label: device }, { status: 201 });
  } catch (error) {
    logDbError("device login", error);
    return Response.json({ error: "Server unavailable." }, { status: 503 });
  }
}
