import { randomBytes } from "node:crypto";

// Server-only. Connecting a phone: the website makes a one-time code and shows it as a QR;
// the phone swaps the code once for its own long-lived device token.
export const pairingMinutes = 10;

// 32 random bytes: unguessable, and the same shape lib/auth/device.ts accepts for tokens.
export function newSecret(): string {
  return randomBytes(32).toString("base64url");
}

// What the QR holds. The phone app opens assetledger:// links, and asks before connecting.
// Nothing else goes in the link: anything in it could be faked by whoever made the QR.
export function pairingLink(server: string, code: string): string {
  const url = new URL("assetledger://pair");
  url.searchParams.set("server", server);
  url.searchParams.set("code", code);
  return url.toString();
}

export function cleanLabel(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const label = v.trim().replace(/\s+/g, " ");
  return label.length >= 1 && label.length <= 60 ? label : null;
}
