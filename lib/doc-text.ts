import { getSql } from "@/lib/db";
import { signedDownloadUrl } from "@/lib/r2";

// The text of a project document (PDF), for AI to read. Scanned drawings have no text.
// Capped so one huge spec book can't use the whole AI budget.
export const maxDocumentChars = 120_000;

export async function documentText(documentId: string, maxChars = maxDocumentChars): Promise<{ title: string; text: string; truncated: boolean }> {
  const rows = (await getSql()`SELECT file_key AS "key", title, reference, revision FROM project_documents WHERE id = ${documentId}`) as { key: string; title: string; reference: string; revision: string }[];
  if (!rows.length) throw new Error("Document not found.");
  const d = rows[0];
  const title = `${d.reference ? `${d.reference} ` : ""}${d.title}${d.revision ? ` (rev ${d.revision})` : ""}`;
  if (!/\.pdf$/i.test(d.key)) return { title, text: "", truncated: false };
  const res = await fetch(await signedDownloadUrl(d.key));
  if (!res.ok) throw new Error(`File storage answered ${res.status}.`);
  // pdf.js runs its worker in this process on the server; loading it here lets the bundled build find it.
  // @ts-expect-error pdf.js ships no types for the worker module
  (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(await res.arrayBuffer()), verbosity: 0 });
  const pdf = await task.promise;
  let text = "";
  for (let n = 1; n <= pdf.numPages && text.length < maxChars; n++) {
    const content = await (await pdf.getPage(n)).getTextContent();
    text += `\n[Page ${n}]\n` + content.items.map((i) => ("str" in i ? i.str : "")).join(" ").replace(/\s+/g, " ");
  }
  await task.destroy();
  return { title, text: text.slice(0, maxChars), truncated: text.length > maxChars };
}
