import { createHash } from "node:crypto";

// Project documents register: input checks and which revision is current. Pure, so it can be tested.

export const documentKinds = ["drawing", "specification", "report", "other"] as const;
export type DocumentKind = (typeof documentKinds)[number];
export type ProjectDocument = {
  id: string; kind: DocumentKind; title: string; reference: string; revision: string; fileName: string;
  sizeBytes: number; uploadedBy: string; role: string; uploadedAt: string;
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

// The newest upload for each kind + reference is current; older ones are superseded.
// Documents with no reference are each their own (never superseded).
export function markCurrent<T extends Pick<ProjectDocument, "id" | "kind" | "reference" | "uploadedAt">>(docs: T[]): (T & { current: boolean })[] {
  const newest = new Map<string, T>();
  for (const d of docs) {
    if (!d.reference) continue;
    const key = `${d.kind}|${d.reference.toUpperCase()}`;
    const seen = newest.get(key);
    if (!seen || d.uploadedAt > seen.uploadedAt) newest.set(key, d);
  }
  return docs.map((d) => ({ ...d, current: !d.reference || newest.get(`${d.kind}|${d.reference.toUpperCase()}`)?.id === d.id }));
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
