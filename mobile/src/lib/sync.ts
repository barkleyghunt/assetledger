import { Directory, File, UploadType } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import type { ServerElement, WorkflowDetail, WorkflowOp, Inbox } from "./types";
import { errorMessage } from "./errors";
import {
  isScanSynced,
  listMeasurements,
  markDefectPhotoUploaded,
  markDefectSynced,
  markScanFilesUploaded,
  markScanSynced,
  saveServerElements,
  unsyncedDefects,
  unsyncedScans,
} from "./db";

export { checkPairing, parsePairingLink } from "./pairing";
export { errorMessage };

// Sends scans and defects to the Asset Ledger web app. Files go straight to
// Cloudflare R2 using signed URLs from the server. Safe to run repeatedly: each
// step is marked done on the phone, and the server ignores repeats.

const SERVER_KEY = "assetledger.serverUrl";
const TOKEN_KEY = "assetledger.deviceToken";

export type Settings = { serverUrl: string; token: string };

export async function loadSettings(): Promise<Settings | null> {
  const [serverUrl, token] = await Promise.all([SecureStore.getItemAsync(SERVER_KEY), SecureStore.getItemAsync(TOKEN_KEY)]);
  return serverUrl && token ? { serverUrl, token } : null;
}

export async function saveSettings(s: Settings) {
  await SecureStore.setItemAsync(SERVER_KEY, s.serverUrl.trim().replace(/\/+$/, ""));
  await SecureStore.setItemAsync(TOKEN_KEY, s.token.trim());
}

// No connection at all (no signal, airplane mode, server unreachable), as opposed to the server saying no.
export class OfflineError extends Error {}
// The server no longer accepts this phone's token (signed out elsewhere or disconnected on the website).
export class SignedOutError extends Error {}

async function request(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new OfflineError("No connection to the server.");
  }
}

async function api<T>(s: Settings, path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await request(`${s.serverUrl}${path}`, {
    method: init?.method ?? "GET",
    headers: { Authorization: `Bearer ${s.token}`, "Content-Type": "application/json" },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !("protection" in (data as object))) throw new SignedOutError("This phone was signed out. Sign in again under Settings.");
  if (!res.ok) throw new Error(errorMessage(data, res.status));
  return data as T;
}

// Swaps a one-time QR code for this phone's own token and saves it in secure storage.
export async function pairPhone(p: { server: string; code: string }): Promise<{ label: string; role: string }> {
  const res = await request(`${p.server}/api/device/pair`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: p.code }),
  });
  const data = (await res.json().catch(() => ({}))) as { token?: string; label?: string; role?: string };
  if (!res.ok || !data.token) throw new Error(errorMessage(data, res.status));
  await saveSettings({ serverUrl: p.server, token: data.token });
  return { label: data.label ?? "This phone", role: data.role ?? "" };
}

// Signs this phone in with the same email and password as the website. Only the phone's own
// token is kept (in secure storage); the password is not saved.
export async function signInPhone(p: { server: string; email: string; password: string; device: string }): Promise<{ role: string }> {
  const server = p.server.trim().replace(/\/+$/, "");
  const res = await request(`${server}/api/device/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: p.email.trim(), password: p.password, device: p.device }),
  });
  const data = (await res.json().catch(() => ({}))) as { token?: string; role?: string };
  if (!res.ok || !data.token) throw new Error(errorMessage(data, res.status));
  await saveSettings({ serverUrl: server, token: data.token });
  return { role: data.role ?? "" };
}

// Stops this phone's token working on the server too, when there's signal; it is forgotten
// on the phone either way. Records not yet sent stay on the phone.
export async function signOutPhone() {
  const s = await loadSettings();
  if (s) {
    await fetch(`${s.serverUrl}/api/device/logout`, { method: "POST", headers: { Authorization: `Bearer ${s.token}` } }).catch(() => undefined);
  }
  await Promise.all([SecureStore.deleteItemAsync(SERVER_KEY), SecureStore.deleteItemAsync(TOKEN_KEY)]);
}

// The shared workflow for one element, as the signed-in person sees it. Needs signal.
export async function getWorkflow(elementId: string): Promise<{ seq: number; me: { name: string; role: string }; element: WorkflowDetail }> {
  const s = await loadSettings();
  if (!s) throw new SignedOutError("Sign in under Settings first.");
  return api(s, `/api/device/workflow?element=${encodeURIComponent(elementId)}`);
}

export async function getInbox(): Promise<Inbox> {
  const s = await loadSettings();
  if (!s) throw new SignedOutError("Sign in under Settings first.");
  return api(s, "/api/device/inbox");
}

// Marks notifications read. If someone else saved first, retries once on the latest version.
export async function markInboxRead(seq: number, ids: number[]): Promise<Inbox> {
  const s = await loadSettings();
  if (!s) throw new SignedOutError("Sign in under Settings first.");
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await request(`${s.serverUrl}/api/device/inbox`, {
      method: "POST",
      headers: { Authorization: `Bearer ${s.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ seq, ids }),
    });
    const data = (await res.json().catch(() => ({}))) as Partial<Inbox>;
    if (res.status === 409 && typeof data.seq === "number" && attempt === 0) {
      seq = data.seq;
      continue;
    }
    if (res.status === 401 && !("protection" in data)) throw new SignedOutError("This phone was signed out. Sign in again under Settings.");
    if (!res.ok || typeof data.seq !== "number" || !Array.isArray(data.notices)) throw new Error(errorMessage(data, res.status));
    return { seq: data.seq, unread: data.unread ?? 0, notices: data.notices };
  }
  throw new Error("Someone else kept updating the workflow. Try again.");
}

export class ConflictError extends Error {
  constructor(message: string, readonly latest: { seq: number; element: WorkflowDetail } | null) {
    super(message);
  }
}

// One stage action, saved with the same rules as the website. seq is the last change this
// phone has seen; if someone else saved first, ConflictError carries the latest version.
export async function sendWorkflow(seq: number, elementId: string, op: WorkflowOp): Promise<{ seq: number }> {
  const s = await loadSettings();
  if (!s) throw new SignedOutError("Sign in under Settings first.");
  const res = await request(`${s.serverUrl}/api/device/workflow`, {
    method: "POST",
    headers: { Authorization: `Bearer ${s.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ seq, element: elementId, op }),
  });
  const data = (await res.json().catch(() => ({}))) as { seq?: number; element?: WorkflowDetail };
  if (res.status === 409) throw new ConflictError(errorMessage(data, 409), data.element && typeof data.seq === "number" ? { seq: data.seq, element: data.element } : null);
  if (res.status === 401 && !("protection" in data)) throw new SignedOutError("This phone was signed out. Sign in again under Settings.");
  // Saved once the server says so; the page reloads the element itself.
  if (!res.ok || typeof data.seq !== "number") throw new Error(errorMessage(data, res.status));
  return { seq: data.seq };
}

export async function testConnection(s: Settings): Promise<{ role: string; device: string }> {
  return api(s, "/api/device/whoami");
}

async function uploadFile(s: Settings, file: File, request: Record<string, unknown>, contentType: string) {
  // A file missing on the phone is a problem with that record only, not a lost connection.
  if (!file.exists) throw new Error(`File ${file.name} is missing on this phone.`);
  const { url } = await api<{ url: string }>(s, "/api/device/uploads", { method: "POST", body: request });
  let result;
  try {
    result = await file.upload(url, {
      httpMethod: "PUT",
      uploadType: UploadType.BINARY_CONTENT,
      headers: { "Content-Type": contentType },
    });
  } catch {
    throw new OfflineError("No connection for the file upload.");
  }
  if (result.status < 200 || result.status >= 300) throw new Error(`File upload failed (${result.status}).`);
}

const contentTypes: Record<string, string> = { obj: "model/obj", usdz: "model/vnd.usdz+zip", jpg: "image/jpeg" };

// Loads the element list and statuses from the web app. Returns false when the phone isn't set up
// or can't reach the server, so callers can keep showing what is already stored.
export async function refreshElements(): Promise<boolean> {
  const s = await loadSettings();
  if (!s) return false;
  try {
    const { elements } = await api<{ elements: ServerElement[] }>(s, "/api/device/elements");
    saveServerElements(elements);
    return true;
  } catch {
    return false;
  }
}

// offline: the phone couldn't reach the server, so the rest was left for the next try.
export type SyncReport = { scans: number; defects: number; errors: string[]; offline: boolean };

export async function syncAll(onProgress?: (message: string) => void): Promise<SyncReport> {
  const s = await loadSettings();
  if (!s) throw new SignedOutError("Sign in under Settings first.");
  const report: SyncReport = { scans: 0, defects: 0, errors: [], offline: false };

  for (const scan of unsyncedScans()) {
    try {
      let names = scan.uploadedNames;
      if (!scan.filesUploaded) {
        const files: File[] =
          scan.method === "photo-set"
            ? new Directory(scan.fileUri).list().filter((f): f is File => f instanceof File)
            : [new File(scan.fileUri)];
        files.sort((a, b) => a.name.localeCompare(b.name));
        for (const [i, f] of files.entries()) {
          onProgress?.(`Uploading ${scan.elementId} scan, file ${i + 1} of ${files.length}`);
          const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
          await uploadFile(s, f, { elementId: scan.elementId, kind: "scan", scanId: scan.id, fileName: f.name }, contentTypes[ext] ?? "application/octet-stream");
        }
        names = files.map((f) => f.name);
        markScanFilesUploaded(scan.id, names);
      }
      onProgress?.(`Recording ${scan.elementId} scan`);
      await api(s, "/api/device/scans", {
        method: "POST",
        body: {
          id: scan.id,
          elementId: scan.elementId,
          method: scan.method,
          fileNames: names,
          photoCount: scan.photoCount,
          vertexCount: scan.vertexCount,
          faceCount: scan.faceCount,
          refTapeMm: scan.refTapeMm,
          refScanMm: scan.refScanMm,
          measurements: listMeasurements(scan.id).map((m) => ({ label: m.label, mm: m.mm })),
          notes: scan.notes,
          capturedAt: scan.capturedAt,
          device: scan.device,
        },
      });
      markScanSynced(scan.id);
      report.scans++;
    } catch (e) {
      if (e instanceof SignedOutError) throw e;
      if (e instanceof OfflineError) {
        report.offline = true;
        return report;
      }
      report.errors.push(`${scan.elementId} scan: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  for (const d of unsyncedDefects()) {
    if (d.scanId && !isScanSynced(d.scanId)) {
      report.errors.push(`${d.elementId} ${d.type}: waiting for its scan to sync.`);
      continue;
    }
    try {
      if (d.photoUri && !d.photoUploaded) {
        onProgress?.(`Uploading ${d.elementId} defect photo`);
        await uploadFile(s, new File(d.photoUri), { elementId: d.elementId, kind: "defect", defectId: d.id }, "image/jpeg");
        markDefectPhotoUploaded(d.id);
      }
      onProgress?.(`Recording ${d.elementId} defect`);
      await api(s, "/api/device/defects", {
        method: "POST",
        body: {
          id: d.id,
          elementId: d.elementId,
          scanId: d.scanId,
          type: d.type,
          severity: d.severity,
          location: d.location,
          sizeMm: d.sizeMm,
          notes: d.notes,
          proposedRepair: d.proposedRepair,
          hasPhoto: d.photoUri != null,
          recordedAt: d.createdAt,
        },
      });
      markDefectSynced(d.id);
      report.defects++;
    } catch (e) {
      if (e instanceof SignedOutError) throw e;
      if (e instanceof OfflineError) {
        report.offline = true;
        return report;
      }
      report.errors.push(`${d.elementId} ${d.type}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  onProgress?.("Updating element list");
  await refreshElements();
  return report;
}
