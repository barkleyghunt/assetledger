"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { criteria, type Element } from "@/app/workflow/workflow-model";
import { reportPhotos, reportSignOffs, reportStatus } from "@/lib/report";
import "./report.css";

type FileLink = { name: string; url: string | null };
type Scan = { id: string; method: string; photoCount: number | null; refTapeMm: number | null; refScanMm: number | null; measurements: { label: string; mm: number | null }[]; notes: string; capturedAt: string; role: string; files: FileLink[] };
type Defect = { id: string; type: string; severity: number; location: string; sizeMm: number | null; notes: string; proposedRepair: string | null; recordedAt: string; role: string; photoUrl: string | null };
// scans and defects are null when they could not be loaded, so the report never says "none" by mistake.
type DocRef = { label: string; detail: string; superseded: boolean };
type Data = { element: Element; me: { name: string; role: string }; scans: Scan[] | null; defects: Defect[] | null; docs: DocRef[] | null };

const severityNames = ["", "Minor", "Low", "Moderate", "High", "Severe"];
const methodNames: Record<string, string> = { "lidar-surface": "3D surface scan (LiDAR)", "lidar-room": "3D room layout (LiDAR)", "photo-set": "Photo set" };
const date = (iso: string) => new Date(iso).toLocaleString("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const notLoaded = <p className="report-missing">Could not be loaded when this report was made. Reload the page before printing.</p>;

// A printable condition report for one element. "Save as PDF" in the browser's print
// dialog makes the PDF; the page itself is laid out for letter paper.
export default function ReportView({ id }: { id: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [problem, setProblem] = useState("");
  const [printedAt] = useState(() => new Date().toISOString());

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [flow, files, docs] = await Promise.all([
          fetch("/api/workflow", { cache: "no-store" }).then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) })),
          fetch(`/api/scans?elementId=${encodeURIComponent(id)}`, { cache: "no-store" }).then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) })),
          fetch(`/api/documents?element=${encodeURIComponent(id)}`, { cache: "no-store" }).then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) })),
        ]);
        if (!active) return;
        if (!flow.ok) return setProblem(flow.body.error ?? "Could not load the workflow. Sign in and try again.");
        const element = (flow.body.model?.elements as Element[] | undefined)?.find((e) => e.id === id);
        if (!element) return setProblem(`No element ${id}.`);
        const list = <T,>(v: unknown): T[] | null => (files.ok && Array.isArray(v) ? (v as T[]) : null);
        type D = { id: string; reference: string; title: string; revision: string; current: boolean };
        const byId = new Map(((docs.ok && Array.isArray(docs.body.documents) ? docs.body.documents : []) as D[]).map((d) => [d.id, d]));
        const refs = docs.ok && Array.isArray(docs.body.links)
          ? (docs.body.links as { documentId: string; detail: string }[]).flatMap((l) => {
            const d = byId.get(l.documentId);
            return d ? [{ label: `${d.reference ? `${d.reference} · ` : ""}${d.title}${d.revision ? ` (rev ${d.revision})` : ""}`, detail: l.detail, superseded: !d.current }] : [];
          })
          : null;
        setData({ element, me: flow.body.me, scans: list<Scan>(files.body.scans), defects: list<Defect>(files.body.defects), docs: refs });
      } catch {
        if (active) setProblem("Could not reach the server.");
      }
    })();
    return () => {
      active = false;
    };
  }, [id]);

  if (!data) return <main className="report"><p>{problem || "Preparing report…"}</p></main>;
  const { element: e, me, scans, defects, docs } = data;
  const status = reportStatus(e);
  const signOffs = reportSignOffs(e);
  const photos = scans ? reportPhotos(scans) : [];
  const scaleChecked = scans ? scans.filter((s) => s.refTapeMm != null && s.refScanMm != null).length : 0;

  return <main className="report">
    <div className="report-tools">
      <Link href="/workflow">← Back</Link>
      <button onClick={() => window.print()}>Print or save as PDF</button>
    </div>
    {problem && <p className="report-note">{problem}</p>}

    <header className="report-head">
      <div>
        <p className="report-kicker">Condition report</p>
        <h1>{e.id} · {e.name}</h1>
        <p>Location: {e.location || "Not recorded"}</p>
      </div>
      <dl>
        <dt>Prepared</dt><dd>{date(printedAt)}</dd>
        <dt>By</dt><dd>{me?.name} ({me?.role})</dd>
      </dl>
    </header>

    <section>
      <h2>Current status</h2>
      <table className="report-facts"><tbody>
        <tr><th>Stage</th><td>{status.stageNumber} of {status.stageCount} · {status.stage}</td></tr>
        <tr><th>Status</th><td><strong className={`report-state state-${status.state.split(" ")[0].toLowerCase()}`}>{status.state}</strong>{status.open.length > 0 && ` · ${status.open.join(" · ")}`}</td></tr>
        <tr><th>Stage requirement</th><td>{status.rule} · {criteria[e.stage]}</td></tr>
        <tr><th>Contractor check</th><td>{status.contractorCheck}</td></tr>
        <tr><th>Consultant approval</th><td>{status.consultantApproval}</td></tr>
        {e.evidence && <tr><th>Evidence</th><td>{e.evidence}</td></tr>}
        {e.note && <tr><th>Latest note</th><td>{e.note}</td></tr>}
      </tbody></table>
    </section>

    <section>
      <h2>Drawings and specifications</h2>
      {!docs ? notLoaded : docs.length === 0 ? <p>None linked.</p> : <ul className="report-list">
        {docs.map((d, i) => <li key={i}>{d.label}{d.detail && ` · ${d.detail}`}{d.superseded && <strong className="report-missing"> (superseded: a newer revision exists)</strong>}</li>)}
      </ul>}
    </section>

    {photos.length > 0 && <section className="report-photos">
      <h2>Photos</h2>
      {/* Signed, short-lived file links: plain images, not the Next.js image optimiser. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <div>{photos.map((p) => <img key={p.url} src={p.url!} alt={p.name} />)}</div>
    </section>}

    <section>
      <h2>Defects{defects ? ` (${defects.length})` : ""}</h2>
      {!defects ? notLoaded : defects.length === 0 ? <p>None recorded.</p> : <table className="report-table">
        <thead><tr><th>Severity</th><th>Type</th><th>Location</th><th>Size</th><th>Notes and proposed repair</th><th>Photo</th></tr></thead>
        <tbody>{defects.map((d) => <tr key={d.id}>
          <td>{severityNames[d.severity] ?? d.severity}</td><td>{d.type}</td><td>{d.location}</td><td>{d.sizeMm != null ? `${d.sizeMm} mm` : ""}</td>
          <td>{d.notes}{d.proposedRepair && <><br /><em>Repair: {d.proposedRepair}</em></>}<br /><small>{date(d.recordedAt)} · {d.role}</small></td>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <td>{d.photoUrl && <img src={d.photoUrl} alt={`${d.type} defect`} />}</td>
        </tr>)}</tbody>
      </table>}
    </section>

    <section>
      <h2>Scans and photo sets{scans ? ` (${scans.length})` : ""}</h2>
      {!scans ? notLoaded : scans.length === 0 ? <p>None recorded.</p> : <>
        <p className="report-small">{scaleChecked} of {scans.length} with a scale check (tape against scan).</p>
        <table className="report-table">
          <thead><tr><th>Captured</th><th>Method</th><th>Scale check</th><th>Measurements and notes</th></tr></thead>
          <tbody>{scans.map((s) => <tr key={s.id}>
            <td>{date(s.capturedAt)}<br /><small>{s.role}</small></td>
            <td>{methodNames[s.method] ?? s.method}{s.method === "photo-set" && s.photoCount ? ` · ${s.photoCount} photos` : ""}</td>
            <td>{s.refTapeMm != null && s.refScanMm != null ? `Tape ${s.refTapeMm} mm / scan ${s.refScanMm} mm` : "None"}</td>
            <td>{s.measurements.map((m) => (m.mm == null ? m.label : `${m.label} ${Math.round(m.mm)} mm`)).join(" · ")}{s.notes && <><br />{s.notes}</>}</td>
          </tr>)}</tbody>
        </table>
      </>}
    </section>

    <section>
      <h2>Sign-offs and progress</h2>
      {signOffs.length === 0 ? <p>None yet.</p> : <table className="report-table">
        <thead><tr><th>Date</th><th>Who</th><th>Stage</th><th>Record</th></tr></thead>
        <tbody>{signOffs.map((s, i) => <tr key={i}><td>{date(s.at)}</td><td>{s.by ? `${s.by} (${s.role})` : s.role}</td><td>{s.stage}</td><td>{s.text}</td></tr>)}</tbody>
      </table>}
    </section>

    <footer className="report-foot">From Asset Ledger. Entries come from the permanent workflow history, which cannot be edited. Comments and questions are in the full history online.</footer>
  </main>;
}
