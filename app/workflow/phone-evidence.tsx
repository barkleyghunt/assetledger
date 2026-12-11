"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";

// three.js is large, so the viewer is only downloaded when someone opens a scan.
const ScanViewer = dynamic(() => import("./scan-viewer"), { ssr: false, loading: () => <p className="hint">Loading 3D viewer…</p> });

type FileLink = { name: string; url: string | null };
type Scan = {
  id: string; method: string; photoCount: number | null; vertexCount: number | null; faceCount: number | null;
  refTapeMm: number | null; refScanMm: number | null; measurements: { label: string; mm: number | null }[];
  notes: string; capturedAt: string; device: string; role: string; files: FileLink[];
};
type Defect = {
  id: string; scanId: string | null; type: string; severity: number; location: string; sizeMm: number | null;
  notes: string; proposedRepair: string; recordedAt: string; role: string; photoUrl: string | null; hasPhoto: boolean;
};
type Result = { scans: Scan[]; defects: Defect[]; filesAvailable: boolean };

const methodNames: Record<string, string> = { "lidar-surface": "LiDAR surface scan", "lidar-room": "LiDAR room layout", "photo-set": "Photo set" };
const severityNames = ["", "Minor", "Low", "Moderate", "High", "Severe"];
const when = (iso: string) => new Date(iso).toLocaleString("en-CA", { timeZone: "America/Toronto", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

// Scans and defects sent from the phone app for one element. Read-only: decisions stay in the workflow.
export default function PhoneEvidence({ elementId }: { elementId: string }) {
  const [viewing, setViewing] = useState<string | null>(null);
  const [data, setData] = useState<Result | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    // Load now and again whenever this tab regains focus, like the rest of the workflow page.
    const load = () => fetch(`/api/scans?elementId=${encodeURIComponent(elementId)}`, { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!live) return;
        if (res.ok) { setData(body as Result); setError(""); }
        else setError(body.error ?? "Could not load phone evidence.");
      })
      .catch(() => live && setError("Could not reach the server."));
    load();
    window.addEventListener("focus", load);
    return () => { live = false; window.removeEventListener("focus", load); };
  }, [elementId]);

  if (error) return <section className="phone-evidence"><h3>From the phone</h3><p className="hint">{error}</p></section>;
  if (!data) return <section className="phone-evidence"><h3>From the phone</h3><p className="hint">Loading…</p></section>;
  const { scans, defects, filesAvailable } = data;

  return <section className="phone-evidence">
    <h3>From the phone</h3>
    {!scans.length && !defects.length && <p className="empty">No scans or defects sent from a phone yet.</p>}
    {!filesAvailable && (scans.length > 0 || defects.some((d) => d.hasPhoto)) && <p className="hint">Files are not viewable yet: file storage is not set up.</p>}
    {defects.map((d) => <article key={d.id} className="phone-card">
      {/* Signed, short-lived file links: next/image would cache them past expiry. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {d.photoUrl && <a href={d.photoUrl} target="_blank" rel="noreferrer"><img src={d.photoUrl} alt={`${d.type} on ${elementId}`} /></a>}
      <div>
        <strong>{d.type} · {severityNames[d.severity] ?? `Severity ${d.severity}`}</strong>
        <span className="hint">{[d.location, d.sizeMm != null ? `${d.sizeMm} mm` : "", when(d.recordedAt), d.role].filter(Boolean).join(" · ")}</span>
        {d.notes && <p>{d.notes}</p>}
        {d.proposedRepair && <p><em>Proposed repair:</em> {d.proposedRepair}</p>}
      </div>
    </article>)}
    {scans.map((s) => {
      const size = s.method === "photo-set" ? `${s.photoCount ?? s.files.length} photos` : s.method === "lidar-room" ? `${s.faceCount ?? 0} surfaces` : `${(s.vertexCount ?? 0).toLocaleString()} points`;
      const scale = s.refTapeMm != null && s.refScanMm != null ? `Scale check: tape ${s.refTapeMm} mm, scan ${s.refScanMm} mm` : "No scale check";
      return <article key={s.id} className="phone-card">
        <div>
          <strong>{methodNames[s.method] ?? s.method}</strong>
          <span className="hint">{size} · {when(s.capturedAt)} · {s.role}</span>
          <span className="hint">{scale}</span>
          {s.measurements.length > 0 && <p>{s.measurements.map((m) => (m.mm == null ? `${m.label} (no value)` : `${m.label} ${Math.round(m.mm)} mm`)).join(" · ")}</p>}
          {s.notes && <p>{s.notes}</p>}
          {s.files.some((f) => f.url) && <p className="phone-files">
            {s.method === "lidar-surface" && s.files.find((f) => f.url && /\.obj$/i.test(f.name)) && <button className="text-button" onClick={() => setViewing(viewing === s.id ? null : s.id)}>{viewing === s.id ? "Hide 3D view" : "View in 3D"}</button>}
            {s.files.filter((f) => f.url).map((f) => <a key={f.name} href={f.url!} target="_blank" rel={/\.usdz$/i.test(f.name) ? "ar noreferrer" : "noreferrer"}>{/\.usdz$/i.test(f.name) ? `${f.name} (opens in AR on iPhone/iPad)` : f.name}</a>)}
          </p>}
          {viewing === s.id && (() => {
            const obj = s.files.find((f) => f.url && /\.obj$/i.test(f.name));
            return obj ? <ScanViewer url={obj.url!} refTapeMm={s.refTapeMm} refScanMm={s.refScanMm} onClose={() => setViewing(null)} /> : null;
          })()}
        </div>
      </article>;
    })}
  </section>;
}
