// Server-only. Writes the real cause of a database failure to the server log, so
// "Database unavailable." in the browser can be traced. Connection strings are removed.
export function logDbError(where: string, error: unknown) {
  const e = error as { code?: string; message?: string; cause?: { message?: string } };
  const text = [e?.code, e?.message, e?.cause?.message].filter(Boolean).join(" · ") || String(error);
  console.error(`[db] ${where}: ${text.replace(/postgres(ql)?:\/\/\S+/g, "[connection string]")}`);
}
