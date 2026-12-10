// Pure helpers (no app imports, so they can be tested with plain Node).

// A readable message from any error reply, including ones not from Asset Ledger itself
// (for example a hosting provider's login wall), never "[object Object]".
export function errorMessage(data: unknown, status: number): string {
  const e = (data as { error?: unknown } | null)?.error;
  if (typeof e === "string" && e) return e;
  if (e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string") {
    const m = (e as { message: string }).message;
    return /protected deployment/i.test(m)
      ? "The server is blocking phones (hosting login is switched on). Ask the project owner."
      : m;
  }
  return `Server error ${status}`;
}
