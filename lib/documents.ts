import { createHash } from "node:crypto";

// Project documents register: input checks and which revision is current. Pure, so it can be tested.

export const documentKinds = ["drawing", "specification", "report", "other"] as const;
export type DocumentKind = (typeof documentKinds)[number];
export type ProjectDocument = {
  id: string; kind: DocumentKind; title: string; reference: string; revision: string; fileName: string;
  sizeBytes: number; uploadedBy: string; role: string; uploadedAt: string; replaces?: string | null;
};
export const maxDocumentBytes = 200 * 1024 * 1024;

export class DocumentInputError extends Error {}

function text(v: unknown, name: string, max: number, required = false): string {
  if (v == null || v === "") {
    if (required) throw new DocumentInputError(`${name} is required.`);
    return "";
  }
  if (typeof v !== "string") throw new DocumentInputError(`${name} must be text.`);
  const t = v.trim().replace(/\s+/g, " ");
  if (required && !t) throw new DocumentInputError(`${name} is required.`);
  if (t.length > max) throw new DocumentInputError(`${name} is too long (max ${max} characters).`);
  return t;
}

export function documentInput(b: Record<string, unknown>) {
  const kind = b.kind as DocumentKind;
  if (!documentKinds.includes(kind)) throw new DocumentInputError("Choose drawing, specification, report or other.");
  return {
    kind,
    title: text(b.title, "Title", 200, true),
    reference: text(b.reference, "Sheet or section number", 60),
    revision: text(b.revision, "Revision", 20),
    fileName: text(b.fileName, "File name", 200, true),
  };
}

export function linkDetail(v: unknown): string {
  return text(v, "Detail", 200);
}

// A document is superseded when a newer upload replaces it (Upload new revision), or when a newer
// upload has the same kind and sheet/section number. replacedBy is the current revision that took
// its place (following a chain of revisions).
export function markCurrent<T extends Pick<ProjectDocument, "id" | "kind" | "reference" | "uploadedAt"> & { replaces?: string | null }>(docs: T[]): (T & { current: boolean; replacedBy: string | null })[] {
  const newest = new Map<string, T>();
  for (const d of docs) {
    if (!d.reference) continue;
    const key = `${d.kind}|${d.reference.toUpperCase()}`;
    const seen = newest.get(key);
    if (!seen || d.uploadedAt > seen.uploadedAt) newest.set(key, d);
  }
  const next = new Map<string, string>();
  for (const d of docs) if (d.replaces) next.set(d.replaces, d.id);
  const byId = new Map(docs.map((d) => [d.id, d]));
  const latest = (d: T): T => {
    const seen = new Set<string>();
    let cur = d;
    for (;;) {
      const n = next.get(cur.id) ?? (cur.reference ? newest.get(`${cur.kind}|${cur.reference.toUpperCase()}`)?.id : undefined);
      if (!n || n === cur.id || seen.has(n) || !byId.has(n)) return cur;
      seen.add(cur.id);
      cur = byId.get(n)!;
    }
  };
  return docs.map((d) => {
    const l = latest(d);
    return { ...d, current: l.id === d.id, replacedBy: l.id === d.id ? null : l.id };
  });
}

// An upload's ID starts with a short tag of the person who asked for the upload link, so only
// they can register that file.
export function uploadId(userId: string, random: string): string {
  return `${ownerTag(userId)}${random.replace(/[^a-f0-9]/gi, "").slice(0, 32)}`;
}
export function ownsUpload(userId: string, id: string): boolean {
  return /^[a-f0-9]{40}$/i.test(id) && id.startsWith(ownerTag(userId));
}
function ownerTag(userId: string): string {
  return createHash("sha256").update(userId).digest("hex").slice(0, 8);
}

// Drawings and specifications set the approved scope. A contractor may upload them (e.g. when
// the consultant doesn't use the app), but can't replace a revision the consultant issued.
export function mayIssue(role: string, kind: DocumentKind, reference: string, existing: Pick<ProjectDocument, "kind" | "reference" | "role">[]): string | null {
  if (role === "Consultant" || !reference || (kind !== "drawing" && kind !== "specification")) return null;
  const ref = reference.toUpperCase();
  return existing.some((d) => d.kind === kind && d.reference.toUpperCase() === ref && d.role === "Consultant")
    ? "The consultant issued this sheet or section. Only the consultant can upload a new revision of it."
    : null;
}
