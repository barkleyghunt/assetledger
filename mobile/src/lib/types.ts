// Field records kept on the phone. They are evidence only: approvals and hold releases
// happen in the Asset Ledger web app under the Consultant role, never on the phone.

export type ScanMethod = "lidar-surface" | "lidar-room" | "photo-set";

export type Element = {
  id: string; // Same element ID as the web catalogue, e.g. GY-192 (max 40 characters)
  name: string;
  location: string;
  material: string;
  createdAt: string;
  // From the web app's workflow. Null for an element added on this phone that the server doesn't know yet.
  stage: number | null; // 0-based, of STAGE_COUNT
  stageName: string | null;
  light: "red" | "amber" | "green" | null;
  status: string | null;
  yourTurn: boolean;
};

// One element as GET /api/device/elements returns it.
export type ServerElement = {
  id: string; name: string; location: string; stage: number; stageName: string;
  light: "red" | "amber" | "green"; status: string; yourTurn: boolean;
};

export type Scan = {
  id: string;
  elementId: string;
  method: ScanMethod;
  fileUri: string; // Model file (LiDAR) or folder of photos (photo set)
  photoCount: number | null;
  vertexCount: number | null;
  faceCount: number | null;
  refTapeMm: number | null; // Tape-measured reference distance
  refScanMm: number | null; // Same distance measured on the scan
  notes: string;
  capturedAt: string;
  device: string;
  synced: boolean;
};

export type Measurement = { id: number; scanId: string; label: string; mm: number; createdAt: string };

export type Defect = {
  id: string;
  elementId: string;
  scanId: string | null;
  type: string;
  severity: number; // 1 (minor) to 5 (urgent)
  location: string;
  sizeMm: number | null;
  notes: string;
  photoUri: string | null;
  proposedRepair: string;
  createdAt: string;
  synced: boolean;
};

// Matches the web app's audit_events kinds. Append-only.
export type FieldEvent = { id: number; elementId: string; kind: "Evidence" | "Comment"; text: string; createdAt: string; synced: boolean };

// For any kind of element: masonry, windows, doors, roofing, metalwork, woodwork, plaster, glass.
export const defectTypes = [
  "Crack",
  "Loss / missing part",
  "Loose / displaced",
  "Rot / decay",
  "Corrosion",
  "Water damage",
  "Spalling / erosion",
  "Open joint",
  "Broken glass",
  "Finish / paint failure",
  "Staining",
  "Biological growth",
  "Failed previous repair",
  "Other",
];

export const severityLabels: Record<number, string> = {
  1: "1 · Minor",
  2: "2 · Monitor",
  3: "3 · Repair",
  4: "4 · Repair soon",
  5: "5 · Urgent",
};

export const methodLabels: Record<ScanMethod, string> = {
  "lidar-surface": "LiDAR surface scan",
  "lidar-room": "LiDAR room layout",
  "photo-set": "Photo set",
};

// One element as GET /api/device/workflow returns it (see lib/phone-status.ts on the server).
// The "blockers" lists say why an action can't be done yet; the server checks again on save.
export type WorkflowDetail = ServerElement & {
  gateRule: string;
  criterion: string;
  evidence: string;
  complete: { label: string; needsLocation: boolean; blockers: string[] } | null;
  approve: { blockers: string[] } | null;
  reviews: { id: number; stageName: string; evidence: string; at: string }[];
  events: { id: number; at: string; role: "Contractor" | "Consultant"; by: string | null; kind: string; stageName: string; text: string }[];
};

export type WorkflowOp =
  | { op: "transition"; type: "complete" | "comment" | "question" | "hold" | "pass"; id: string; text: string; location?: string; confirmed?: boolean }
  | { op: "decideReview"; id: number; accept: boolean; reason: string };

// One notification in the phone's inbox (from /api/device/inbox).
export type NoticeType = "stop" | "hold" | "question" | "other";
export type InboxNotice = { id: number; element: string; elementName: string; text: string; at: string; read: boolean; type?: NoticeType };
export type Inbox = { seq: number; unread: number; notices: InboxNotice[] };
