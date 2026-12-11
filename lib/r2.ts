import { AwsClient } from "aws4fetch";

// Server-only. Cloudflare R2 (S3-compatible) for scan and photo files.
// Files go straight from the phone to R2 with short-lived signed URLs, so large
// scans never pass through the web server.

function env(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set. Add the R2 settings to .env.local (see .env.example).`);
  return value;
}

// True when all four R2 settings are present. Without them, records still load but files have no links.
export function r2Configured(): boolean {
  return ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"].every((n) => !!process.env[n]?.trim());
}

function client() {
  return new AwsClient({
    accessKeyId: env("R2_ACCESS_KEY_ID"),
    secretAccessKey: env("R2_SECRET_ACCESS_KEY"),
    service: "s3",
    region: "auto",
  });
}

function objectUrl(key: string, expiresSec: number): URL {
  const url = new URL(`https://${env("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com/${env("R2_BUCKET")}/${key.split("/").map(encodeURIComponent).join("/")}`);
  url.searchParams.set("X-Amz-Expires", String(expiresSec));
  return url;
}

// Signed PUT the phone uses to upload one file. Valid for 1 hour.
export async function signedUploadUrl(key: string): Promise<string> {
  const signed = await client().sign(new Request(objectUrl(key, 3600), { method: "PUT" }), { aws: { signQuery: true } });
  return signed.url;
}

// Signed GET for viewing a file in the web app. Valid for 15 minutes.
// contentType makes the browser show the file (e.g. a PDF) instead of only downloading it.
export async function signedDownloadUrl(key: string, contentType?: string): Promise<string> {
  const url = objectUrl(key, 900);
  if (contentType) url.searchParams.set("response-content-type", contentType);
  const signed = await client().sign(new Request(url, { method: "GET" }), { aws: { signQuery: true } });
  return signed.url;
}

// Size in bytes of an uploaded file, or null if it isn't there.
export async function objectSize(key: string): Promise<number | null> {
  const signed = await client().sign(new Request(objectUrl(key, 300), { method: "HEAD" }), { aws: { signQuery: true } });
  const res = await fetch(signed.url, { method: "HEAD" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`File storage answered ${res.status}.`);
  return Number(res.headers.get("content-length") ?? 0);
}

// Object keys are built on the server only, from validated IDs.
const safe = /^[A-Za-z0-9_-]{1,80}$/;
export function scanFileKey(elementId: string, scanId: string, fileName: string): string | null {
  const element = elementId.replace(/[^A-Za-z0-9_-]/g, "_");
  if (!safe.test(scanId) || !/^[A-Za-z0-9_-]{1,80}\.(obj|usdz|jpg|jpeg)$/i.test(fileName)) return null;
  return `elements/${element}/scans/${scanId}/${fileName}`;
}

export function defectPhotoKey(elementId: string, defectId: string): string | null {
  const element = elementId.replace(/[^A-Za-z0-9_-]/g, "_");
  if (!safe.test(defectId)) return null;
  return `elements/${element}/defects/${defectId}.jpg`;
}

// Project documents: PDF drawings and specs, or images and Office files.
export const documentTypes: Record<string, string> = {
  pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
export function documentKey(documentId: string, fileName: string): string | null {
  const ext = /\.([a-z]+)$/i.exec(fileName)?.[1]?.toLowerCase();
  if (!safe.test(documentId) || !ext || !documentTypes[ext]) return null;
  return `documents/${documentId}/file.${ext}`;
}
