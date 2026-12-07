// Pure checks for Asset Ledger QR links (no app imports, so they can be tested with plain Node).

// Reads an Asset Ledger QR link: assetledger://pair?server=https://…&code=…
export function parsePairingLink(raw: string): { server: string; code: string } | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "assetledger:" || (url.hostname !== "pair" && url.pathname.replace(/^\/+/, "") !== "pair")) return null;
    return checkPairing(url.searchParams.get("server"), url.searchParams.get("code"));
  } catch {
    return null;
  }
}

export function checkPairing(server: unknown, code: unknown): { server: string; code: string } | null {
  if (typeof server !== "string" || typeof code !== "string") return null;
  if (!/^https:\/\/[^/\s]+$/.test(server.replace(/\/+$/, "")) || !/^[A-Za-z0-9_-]{32,128}$/.test(code)) return null;
  return { server: server.replace(/\/+$/, ""), code };
}
