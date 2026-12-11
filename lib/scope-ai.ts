// What we ask the AI, and how its answers are checked, for scope cards and scope checks.
// Pure (no network), so it can be tested.
import type { ScopeLine } from "../app/workflow/workflow-model.ts";

export type Source = { title: string; detail: string; text: string };

export const draftSystem = `You help a heritage conservation contractor and consultant record the approved scope of work for one building element (a stone, panel, window, door, roof piece, etc.).
Read only the documents given. Write the scope as short lines: what may be done to this element, with which methods and materials, tolerances, where the work happens (in situ, shop, storage), hold points and protections.
Every line must cite where it comes from (sheet and detail, or spec section and clause), exactly as written in the documents. Never invent a requirement or a reference. If the documents don't cover something, leave it out.
Answer with JSON only: {"lines":[{"topic":"...","requirement":"...","ref":"..."}],"note":"anything unclear or conflicting, or empty"}`;

export function draftPrompt(element: { id: string; name: string; location: string }, sources: Source[]): string {
  return `Element: ${element.id} — ${element.name}${element.location ? ` (${element.location})` : ""}\n\n` +
    sources.map((s, i) => `=== Document ${i + 1}: ${s.title}${s.detail ? ` — applies here: ${s.detail}` : ""} ===\n${s.text || "(no readable text)"}`).join("\n\n");
}

export function parseDraft(answer: unknown): { lines: ScopeLine[]; note: string } {
  const a = (answer ?? {}) as { lines?: unknown; note?: unknown };
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const lines = (Array.isArray(a.lines) ? a.lines : [])
    .map((l) => ({ topic: str((l as ScopeLine)?.topic, 80), requirement: str((l as ScopeLine)?.requirement, 600), ref: str((l as ScopeLine)?.ref, 120) }))
    .filter((l) => l.requirement)
    .slice(0, 40);
  return { lines, note: str(a.note, 2000) };
}

export const checkSystem = `You check one proposed piece of work, or a record of work done, against the confirmed scope of work for a heritage building element.
Say whether it is within the scope, outside it, or unclear. Outside means it adds, changes or leaves out something the scope requires (method, material, location, tolerance, hold point). Unclear means the scope doesn't say.
For each finding, quote the scope line it relates to (its ref). Be specific and brief. Don't judge workmanship or anything the scope doesn't cover.
Answer with JSON only: {"verdict":"within|outside|unclear","findings":[{"text":"...","ref":"..."}]}`;

export function checkPrompt(element: { id: string; name: string }, scope: ScopeLine[], entry: string): string {
  return `Element: ${element.id} — ${element.name}\n\nConfirmed scope:\n` +
    scope.map((l, i) => `${i + 1}. ${l.topic ? `${l.topic}: ` : ""}${l.requirement}${l.ref ? ` [${l.ref}]` : ""}`).join("\n") +
    `\n\nProposed or recorded work:\n${entry}`;
}

export type Check = { verdict: "within" | "outside" | "unclear"; findings: { text: string; ref: string }[] };
export function parseCheck(answer: unknown): Check {
  const a = (answer ?? {}) as { verdict?: unknown; findings?: unknown };
  const verdict = a.verdict === "within" || a.verdict === "outside" ? a.verdict : "unclear";
  const findings = (Array.isArray(a.findings) ? a.findings : [])
    .map((f) => ({ text: typeof f?.text === "string" ? f.text.trim().slice(0, 600) : "", ref: typeof f?.ref === "string" ? f.ref.trim().slice(0, 120) : "" }))
    .filter((f) => f.text)
    .slice(0, 12);
  return { verdict, findings };
}
