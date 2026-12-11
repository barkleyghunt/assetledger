"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import DrawingView from "@/components/drawing-view";
import CropPicker from "./crop-picker";
import PageBox from "./page-box";
import { rotation } from "@/lib/crop";
import type { Area, AreaKind, Box } from "@/lib/areas";
import type { ProjectDocument } from "@/lib/documents";
import "./map.css";

type Doc = ProjectDocument & { current: boolean; replacedBy: string | null };
type KeyPlan = { documentId: string; page: number } | null;
const kindNames: Record<AreaKind, string> = { elevation: "Elevation", roof: "Roof", floor: "Floor", zone: "Zone", site: "Site" };
const blank = (box: Box | null): Area => ({ code: "", name: "", kind: "elevation", box, documentId: null, page: 1 });
const docLabel = (d: Doc) => `${d.reference ? `${d.reference} · ` : ""}${d.title}${d.revision ? ` (rev ${d.revision})` : ""}`;

async function call(url: string, init?: RequestInit) {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "content-type": "application/json", ...init?.headers } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? "Something went wrong.");
  return body;
}

// Project map setup: choose the key plan, then draw a box on it for each elevation, roof,
// floor or zone and say which drawing shows that area. Element tagging and the live
// colour view build on this.
export default function MapPage() {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [keyPlan, setKeyPlan] = useState<KeyPlan>(null);
  const [areas, setAreas] = useState<Area[]>([]);
  const [role, setRole] = useState("");
  const [planPick, setPlanPick] = useState({ documentId: "", page: 1 });
  const [editing, setEditing] = useState<Area | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const layer = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const [d, a] = await Promise.all([call("/api/documents"), call("/api/areas")]);
    return { docs: d.documents as Doc[], keyPlan: a.keyPlan as KeyPlan, areas: a.areas as Area[], role: (a.me?.role as string) ?? "" };
  }, []);
  const apply = useCallback((r: { docs: Doc[]; keyPlan: KeyPlan; areas: Area[]; role: string }) => {
    setRole(r.role);
    setDocs(r.docs);
    setKeyPlan(r.keyPlan);
    setAreas(r.areas);
    if (r.keyPlan) setPlanPick(r.keyPlan);
  }, []);
  useEffect(() => {
    let active = true;
    load().then((r) => active && apply(r)).catch((e) => active && setMessage(e.message));
    return () => {
      active = false;
    };
  }, [load, apply]);

  async function save(run: () => Promise<unknown>, done: string) {
    setBusy(true);
    setMessage("");
    try {
      await run();
      apply(await load());
      setMessage(done);
      return true;
    } catch (e) {
      setMessage((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const drawings = docs.filter((d) => d.current && (d.kind === "drawing" || /\.(pdf|png|jpe?g)$/i.test(d.fileName)));
  const planDoc = keyPlan ? docs.find((d) => d.id === keyPlan.documentId) : undefined;

  // Drawing a new box: press, drag, release. Positions are fractions of the key plan.
  const point = (e: PointerEvent) => {
    const r = layer.current!.getBoundingClientRect();
    return { x: Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1), y: Math.min(Math.max((e.clientY - r.top) / r.height, 0), 1) };
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.target !== layer.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = point(e);
    setIsNew(true);
    setEditing(blank({ ...drag.current, w: 0, h: 0 }));
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const p = point(e);
    const s = drag.current;
    setEditing((a) => a && { ...a, box: { x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) } });
  };
  // Only a drag in progress ends here; a click on a saved area never clears the selection.
  const up = () => {
    if (!drag.current) return;
    drag.current = null;
    setEditing((a) => (a?.box && (a.box.w < 0.01 || a.box.h < 0.01) ? null : a));
  };

  const shown = [...areas.filter((a) => !editing || a.code !== editing.code || isNew), ...(editing?.box ? [editing] : [])];

  return <main className="map">
    <Link href="/workflow" style={{ color: "#1c1c1e", fontWeight: 600 }}>← Workflow</Link>
    <h1>Project map</h1>
    <p className="muted">Set up the key plan once: draw a box for each elevation, roof, floor or zone, and say which drawing shows it. Elements are then tagged on those drawings.</p>

    <h2>1. Key plan</h2>
    {drawings.length === 0 ? <p className="muted">Upload the key plan or site plan first, under <Link href="/documents">Drawings &amp; specs</Link>.</p> : <form className="map-row" onSubmit={(e) => { e.preventDefault(); void save(() => call("/api/areas", { method: "POST", body: JSON.stringify({ keyPlan: planPick }) }), "Key plan saved."); }}>
      <label>Drawing
        <select value={planPick.documentId} onChange={(e) => setPlanPick({ ...planPick, documentId: e.target.value })}>
          <option value="">Choose…</option>
          {drawings.map((d) => <option key={d.id} value={d.id}>{docLabel(d)}</option>)}
        </select>
      </label>
      <PageBox key={planPick.documentId || "none"} documentId={planPick.documentId || null} fileName={docs.find((d) => d.id === planPick.documentId)?.fileName} value={planPick.page} onChange={(page) => setPlanPick({ ...planPick, page })} />
      <button className="map-btn" disabled={busy || !planPick.documentId}>Use as key plan</button>
    </form>}

    {planDoc && keyPlan && <>
      <h2>2. Areas</h2>
      <p className="muted">Drag on the plan to draw an area. Click an area to change it.</p>
      <div className="map-plan">
        <DrawingView key={`${planDoc.id}-${keyPlan.page}`} documentId={planDoc.id} fileName={planDoc.fileName} page={keyPlan.page}>
          <div ref={layer} className="map-layer" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} role="application" aria-label="Key plan. Drag to draw an area.">
            {shown.filter((a) => a.box).map((a) => <div key={a === editing ? "editing" : a.code}
              className={`map-box ${editing && (a === editing || a.code === editing.code) ? "selected" : ""} ${a === editing && isNew ? "draft" : ""}`}
              style={{ left: `${a.box!.x * 100}%`, top: `${a.box!.y * 100}%`, width: `${a.box!.w * 100}%`, height: `${a.box!.h * 100}%` }}
              onPointerDown={(e) => { e.stopPropagation(); if (a !== editing) { setIsNew(false); setEditing({ ...a }); } }}>
              <span>{a.code || "New"}</span>
            </div>)}
          </div>
        </DrawingView>
      </div>
    </>}

    {editing && <form className="map-form" onSubmit={(e) => { e.preventDefault(); void save(() => call("/api/areas", { method: "POST", body: JSON.stringify({ area: editing, create: isNew }) }), `${editing.code.toUpperCase()} saved.`).then((ok) => ok && setEditing(null)); }}>
      <strong>{isNew ? "New area" : `Area ${editing.code}`}</strong>
      <div className="map-row">
        <label>Code<input value={editing.code} disabled={!isNew} onChange={(e) => setEditing({ ...editing, code: e.target.value.toUpperCase() })} placeholder="S, RF, L2" maxLength={13} style={{ width: 110 }} required /></label>
        <label>Name<input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="South elevation" maxLength={80} required /></label>
        <label>Type<select value={editing.kind} onChange={(e) => setEditing({ ...editing, kind: e.target.value as AreaKind })}>{(Object.keys(kindNames) as AreaKind[]).map((k) => <option key={k} value={k}>{kindNames[k]}</option>)}</select></label>
      </div>
      <div className="map-row">
        <label>Drawing that shows this area
          <select value={editing.documentId ?? ""} onChange={(e) => setEditing({ ...editing, documentId: e.target.value || null })}>
            <option value="">Not yet</option>
            {drawings.map((d) => <option key={d.id} value={d.id}>{docLabel(d)}</option>)}
            {editing.documentId && !drawings.some((d) => d.id === editing.documentId) && (() => {
              const old = docs.find((d) => d.id === editing.documentId);
              return <option value={editing.documentId}>{old ? `${docLabel(old)} · superseded` : "Earlier drawing"}</option>;
            })()}
          </select>
        </label>
        <PageBox key={editing.documentId ?? "none"} documentId={editing.documentId} fileName={docs.find((d) => d.id === editing.documentId)?.fileName} value={editing.page} onChange={(page) => setEditing({ ...editing, page })} />
      </div>
      {editing.documentId && (() => {
        const d = docs.find((x) => x.id === editing.documentId);
        return d ? <details className="map-crop" open={!!editing.crop}>
          <summary><strong>Part of the sheet</strong> <span className="muted">({editing.crop ? "cropped" : "whole sheet"}{editing.rotate ? `, turned ${editing.rotate}°` : ""})</span></summary>
          <CropPicker documentId={d.id} fileName={d.fileName} page={editing.page} crop={editing.crop ?? null} rotate={rotation(editing.rotate)} onChange={(crop, rotate) => setEditing({ ...editing, crop, rotate })} />
        </details> : null;
      })()}
      {!isNew && editing.primaryBy && role !== "Consultant" && <p className="primary-wait" style={{ fontSize: 14 }}>Changing the drawing, page or crop will need the consultant to confirm it again.</p>}
      <p className="muted" style={{ fontSize: 14 }}>The code is the first part of element numbers here, e.g. {editing.code || "S"}-WN-03.</p>
      <div className="map-row">
        <button className="map-btn" disabled={busy || !editing.code || !editing.name.trim()}>Save area</button>
        <button type="button" className="map-btn plain" onClick={() => setEditing(null)}>Cancel</button>
        {!isNew && <button type="button" className="map-btn danger" disabled={busy} onClick={() => { if (window.confirm(`Remove ${editing.code} from the map? Its drawing and elements are not affected.`)) void save(() => call(`/api/areas?code=${encodeURIComponent(editing.code)}`, { method: "DELETE" }), `${editing.code} removed.`).then((ok) => ok && setEditing(null)); }}>Remove from map</button>}
      </div>
    </form>}

    {message && <p role="status" style={{ marginTop: 14, fontWeight: 600 }}>{message}</p>}

    {areas.length > 0 && <>
      <h2>Areas ({areas.length})</h2>
      {(() => {
        const old = areas.filter((a) => { const d = docs.find((x) => x.id === a.documentId); return d && !d.current; });
        return old.length > 0 ? <p className="unconfirmed-banner">{old.length} area{old.length === 1 ? " uses" : "s use"} an older revision of {old.length === 1 ? "its" : "their"} drawing.{" "}
          <button className="text-button" disabled={busy} onClick={() => void save(() => call("/api/areas", { method: "POST", body: JSON.stringify({ switchDrawing: "*" }) }), "Areas moved to the new revision. Check each one's page and crop; tags stay where they were on the sheet.")}>Switch all to the new revision</button></p> : null;
      })()}
      <ul className="map-list">{areas.map((a) => {
        const d = docs.find((x) => x.id === a.documentId);
        return <li key={a.code}>
          <span><Link href={`/map/${encodeURIComponent(a.code)}`}><strong>{a.code}</strong> · {a.name}</Link> <span className="muted">({kindNames[a.kind]}{a.box ? "" : ", not on the key plan"})</span></span>
          <span className="muted">{d ? `${docLabel(d)}${a.page > 1 ? `, page ${a.page}` : ""}${a.crop ? ", cropped" : ""}${d.current ? "" : " · superseded"}` : "No drawing yet"}</span>
          {d && !d.current && d.replacedBy && <button className="map-btn plain" disabled={busy} onClick={() => void save(() => call("/api/areas", { method: "POST", body: JSON.stringify({ switchDrawing: a.code }) }), `${a.code} now uses the new revision. Check its page and crop.`)}>Switch to new revision</button>}
          {a.documentId && (a.primaryBy
            ? <span className="primary-ok">Primary drawing · confirmed by {a.primaryBy}</span>
            : role === "Consultant"
              ? <button className="map-btn" disabled={busy} onClick={() => void save(() => call("/api/areas", { method: "POST", body: JSON.stringify({ confirmPrimary: a.code }) }), `${a.code}: primary drawing confirmed.`)}>Confirm as primary drawing</button>
              : <span className="primary-wait">Waiting for the consultant to confirm this drawing</span>)}
        </li>;
      })}</ul>
    </>}
  </main>;
}
