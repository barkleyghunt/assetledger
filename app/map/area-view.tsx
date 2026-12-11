"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import DrawingView from "@/components/drawing-view";
import { readSheetText } from "@/components/sheet-text";
import { inView, pageToView, rotation, viewToPage } from "@/lib/crop";
import { findLabels, type FoundLabel } from "@/lib/drawing-labels";
import type { Area } from "@/lib/areas";
import type { ProjectDocument } from "@/lib/documents";
import { checkNumbers, elementTypes, nextNumber, parseNumber } from "@/lib/numbering";
import { stages, type Element, type Model } from "@/app/workflow/workflow-model";
import "./map.css";

type Doc = ProjectDocument & { current: boolean };
type Position = { elementId: string; areaCode: string; x: number; y: number };
type Data = { area: Area; doc: Doc | null; model: Model; seq: number; positions: Position[] };
// Masonry, cladding and roofing are numbered on a bay and course grid; the rest just in order.
const gridTypes = new Set(["ST", "BR", "TC", "CS", "RF"]);
const lightWords: Record<string, string> = { red: "Stopped", amber: "In progress or waiting", green: "Clear" };

async function call(url: string, init?: RequestInit) {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "content-type": "application/json", ...init?.headers } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error ?? "Something went wrong."), { body, status: res.status });
  return body;
}

// One area's drawing with every element on it as a coloured dot. In Tag mode, choose the
// element type, click on the drawing, and the element is registered with the next number.
export default function AreaView({ code }: { code: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [problem, setProblem] = useState("");
  const [mode, setMode] = useState<"view" | "tag">("view");
  const [type, setType] = useState("WN");
  const [grid, setGrid] = useState({ bay: 1, course: 1 });
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [placing, setPlacing] = useState("");
  // Labels read from the drawing, waiting for review before they're registered.
  const [found, setFound] = useState<(FoundLabel & { use: boolean })[] | null>(null);
  const [elementWord, setElementWord] = useState("Panel");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const layer = useRef<HTMLDivElement>(null);

  const load = useCallback(async (): Promise<Data> => {
    const [a, d, w, p] = await Promise.all([call("/api/areas"), call("/api/documents"), call("/api/workflow"), call(`/api/positions?area=${encodeURIComponent(code)}`)]);
    const area = (a.areas as Area[]).find((x) => x.code === code);
    if (!area) throw new Error(`No area ${code} on the project map.`);
    return { area, doc: (d.documents as Doc[]).find((x) => x.id === area.documentId) ?? null, model: w.model, seq: w.seq, positions: p.positions };
  }, [code]);
  useEffect(() => {
    let active = true;
    load().then((r) => active && setData(r)).catch((e) => active && setProblem(e.message));
    return () => {
      active = false;
    };
  }, [load]);

  if (!data) return <main className="map"><Link href="/map" style={{ color: "#1c1c1e", fontWeight: 600 }}>← Project map</Link><p>{problem || "Loading area…"}</p></main>;
  const { area, doc, model, positions } = data;
  const byId = new Map(model.elements.map((e) => [e.id, e]));
  // Positions are kept on the whole sheet; this area may show only part of it, turned.
  const crop = area.crop ?? null, turn = rotation(area.rotate);
  const here = positions.filter((p) => byId.has(p.elementId)).map((p) => ({ ...p, view: pageToView(p, crop, turn) })).filter((p) => inView(p.view));
  const allIds = model.elements.map((e) => e.id);
  const useGrid = gridTypes.has(type);
  const at = { location: area.code, type, bay: useGrid ? grid.bay : null, course: useGrid ? grid.course : null };
  const next = nextNumber(allIds, at);
  const placed = new Set(positions.map((p) => p.elementId));
  const unplaced = model.elements.filter((e) => !placed.has(e.id));
  const areaIds = allIds.filter((id) => parseNumber(id)?.location === area.code);
  const checks = checkNumbers(areaIds);
  const sel: Element | undefined = selected ? byId.get(selected) : undefined;

  async function run(work: () => Promise<string>) {
    setBusy(true);
    setMessage("");
    let done: string;
    try {
      done = await work();
    } catch (e) {
      setMessage((e as Error).message);
      if ((e as { status?: number }).status === 409) setData(await load().catch(() => data));
      setBusy(false);
      return;
    }
    // Saved. A failed refresh after that is reported as such, not as a failed save.
    try {
      setData(await load());
      setMessage(done);
    } catch {
      setMessage(`${done} Reload the page to see it.`);
    } finally {
      setBusy(false);
    }
  }

  // A click on the drawing: tag a new element, place an unplaced one, or move the selected one.
  function click(e: MouseEvent<HTMLDivElement>) {
    if (e.target !== layer.current || busy) return;
    const r = layer.current.getBoundingClientRect();
    const onSheet = viewToPage({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }, crop, turn);
    const x = Math.round(onSheet.x * 100000) / 100000;
    const y = Math.round(onSheet.y * 100000) / 100000;
    const place = (elementId: string) => call("/api/positions", { method: "POST", body: JSON.stringify({ elementId, areaCode: area.code, x, y }) });
    if (moving) {
      const id = moving;
      setMoving(null);
      return void run(async () => (await place(id), `${id} moved.`));
    }
    if (mode !== "tag") return;
    if (placing) {
      const id = placing;
      setPlacing("");
      return void run(async () => (await place(id), `${id} placed.`));
    }
    const label = name.trim() || `${elementTypes[type]}, ${area.name}`;
    void run(async () => {
      await call("/api/workflow", { method: "POST", body: JSON.stringify({ seq: data!.seq, op: { op: "addElement", id: next, name: label, location: area.name } }) });
      setSelected(next);
      try {
        await place(next);
      } catch {
        // Registered but not placed: offer it for placing rather than tagging a new one.
        setPlacing(next);
        return `${next} is registered but couldn't be placed. Click the drawing again to place it.`;
      }
      return `${next} tagged.`;
    });
  }

  // Reads the labels printed on this part of the drawing (e.g. panel numbers) for review.
  async function readLabels() {
    if (!doc) return;
    setBusy(true);
    setMessage("");
    try {
      const labels = findLabels(await readSheetText(doc.id, area.page), crop);
      if (!labels.length) setMessage("No element labels found in this part of the drawing. Scanned drawings have no readable text; tag by hand instead.");
      const order = (a: FoundLabel, b: FoundLabel) => a.label.localeCompare(b.label, undefined, { numeric: true });
      setFound([...labels].sort(order).map((l) => ({ ...l, use: !byId.has(l.label) })));
    } catch {
      setMessage("This drawing's text couldn't be read.");
    } finally {
      setBusy(false);
    }
  }
  // Registers the chosen labels that are new, then places all chosen ones where they're printed.
  function importLabels() {
    const chosen = (found ?? []).filter((f) => f.use);
    const fresh = chosen.filter((f) => !byId.has(f.label));
    void run(async () => {
      if (fresh.length) {
        await call("/api/workflow", { method: "POST", body: JSON.stringify({ seq: data!.seq, op: { op: "addElements", elements: fresh.map((f) => ({ id: f.label, name: `${elementWord} ${f.label}${f.detail ? ` · detail ${f.detail}` : ""}`, location: area.name })) } }) });
      }
      await call("/api/positions", { method: "POST", body: JSON.stringify({ areaCode: area.code, placements: chosen.map((f) => ({ elementId: f.label, x: Math.round(f.x * 100000) / 100000, y: Math.round(f.y * 100000) / 100000 })) }) });
      setFound(null);
      return `${fresh.length} registered and ${chosen.length} placed from the drawing.`;
    });
  }
  return <main className="map map-wide">
    <Link href="/map" style={{ color: "#1c1c1e", fontWeight: 600 }}>← Project map</Link>
    <h1>{area.code} · {area.name}</h1>
    <p className="muted">{here.length} element{here.length === 1 ? "" : "s"} on this drawing · {here.filter((p) => byId.get(p.elementId)?.light === "red").length} stopped</p>

    {doc && !area.primaryBy && <p className="unconfirmed-banner">This drawing hasn&apos;t been confirmed by the consultant as the primary drawing for {area.code} yet. Tags placed now stay on the sheet if it is confirmed.</p>}
    <div className="area-layout" style={{ marginTop: 16 }}>
      <div className="map-plan" style={{ marginTop: 0 }}>
        {doc ? <DrawingView key={`${doc.id}-${area.page}-${crop ? Object.values(crop).join(",") : "all"}-${turn}`} documentId={doc.id} fileName={doc.fileName} page={area.page} crop={crop} rotate={turn}>
          <div ref={layer} className={`area-layer ${mode === "tag" || moving ? "tagging" : ""}`} onClick={click} role="application" aria-label={mode === "tag" ? "Drawing. Click to tag an element." : "Drawing with elements"}>
            {here.map((p) => {
              const e = byId.get(p.elementId)!;
              return <span key={p.elementId}>
                <button className={`dot ${e.light} ${selected === e.id ? "selected" : ""}`} style={{ left: `${p.view.x * 100}%`, top: `${p.view.y * 100}%` }}
                  aria-label={`${e.id}, ${e.name}, ${lightWords[e.light]}`} onClick={(ev) => { ev.stopPropagation(); setSelected(e.id); setMoving(null); }} />
                <span className="dot-label" style={{ left: `${p.view.x * 100}%`, top: `${p.view.y * 100}%` }}>{e.id}</span>
              </span>;
            })}
          </div>
        </DrawingView> : <p style={{ padding: 16 }}>No drawing for this area yet. Choose one on the <Link href="/map">project map</Link>.</p>}
      </div>

      <aside className="side">
        <div className="mode" role="group" aria-label="Mode">
          <button aria-pressed={mode === "view"} onClick={() => { setMode("view"); setPlacing(""); }}>View</button>
          <button aria-pressed={mode === "tag"} onClick={() => setMode("tag")} disabled={!doc}>Tag elements</button>
        </div>

        {mode === "tag" && <>
          <label>Type
            <select value={type} onChange={(e) => setType(e.target.value)}>{Object.entries(elementTypes).map(([k, v]) => <option key={k} value={k}>{k} · {v}</option>)}</select>
          </label>
          {useGrid && <div className="pair">
            <label>Bay<input type="number" min={1} value={grid.bay} onChange={(e) => setGrid({ ...grid, bay: Math.max(1, Number(e.target.value) || 1) })} /></label>
            <label>Course<input type="number" min={1} value={grid.course} onChange={(e) => setGrid({ ...grid, course: Math.max(1, Number(e.target.value) || 1) })} /></label>
          </div>}
          <label>Description (optional)<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder={`${elementTypes[type]}, ${area.name}`} /></label>
          {placing ? <p className="muted">Click on the drawing to place <strong>{placing}</strong>.</p> : <>
            <span className="muted" style={{ fontSize: 14 }}>Next number</span>
            <span className="next-number">{next}</span>
            <p className="muted" style={{ fontSize: 14, margin: 0 }}>Click on the drawing to tag it. Left to right as you face it{useGrid ? ", courses bottom up" : ""}.</p>
          </>}
          {doc && /\.pdf$/i.test(doc.fileName) && !found && <div className="import-box">
            <strong>Labels already on the drawing?</strong>
            <p className="muted" style={{ fontSize: 14, margin: "4px 0 8px" }}>If the drawing numbers each piece (e.g. S08, W310), read them in with their positions instead of tagging by hand.</p>
            <button className="map-btn plain" disabled={busy} onClick={() => void readLabels()}>Read labels from drawing</button>
          </div>}
          {found && found.length > 0 && <div className="import-box">
            <strong>{found.length} labels found{crop ? " in this crop" : ""}</strong>
            <p className="muted" style={{ fontSize: 14, margin: "4px 0" }}>Check the list. Already registered ones are only placed. Repeats elsewhere on the sheet are ignored.</p>
            <label>Describe them as<input value={elementWord} maxLength={40} onChange={(e) => setElementWord(e.target.value)} placeholder="Panel" /></label>
            <div className="map-row" style={{ margin: "6px 0" }}>
              <button type="button" className="text-button" onClick={() => setFound(found.map((f) => ({ ...f, use: true })))}>All</button>
              <button type="button" className="text-button" onClick={() => setFound(found.map((f) => ({ ...f, use: false })))}>None</button>
            </div>
            <ul className="import-list">{found.map((f, i) => <li key={f.label}>
              <label style={{ flexDirection: "row", alignItems: "center", fontWeight: 400 }}>
                <input type="checkbox" checked={f.use} onChange={(e) => setFound(found.map((x, j) => (j === i ? { ...x, use: e.target.checked } : x)))} style={{ minHeight: 0 }} />
                <strong>{f.label}</strong>{f.detail && <span className="muted"> · detail {f.detail}</span>}{byId.has(f.label) && <span className="muted"> · registered</span>}
              </label>
            </li>)}</ul>
            <div className="map-row">
              <button className="map-btn" disabled={busy || !found.some((f) => f.use) || !elementWord.trim()} onClick={importLabels}>Register and place {found.filter((f) => f.use).length}</button>
              <button className="map-btn plain" onClick={() => setFound(null)}>Cancel</button>
            </div>
          </div>}
          {unplaced.length > 0 && <label>Or place an existing element
            <select value={placing} onChange={(e) => setPlacing(e.target.value)}>
              <option value="">Choose…</option>
              {unplaced.map((e) => <option key={e.id} value={e.id}>{e.id} · {e.name}</option>)}
            </select>
          </label>}
          {(checks.duplicates.length > 0 || checks.gaps.length > 0) && <p style={{ color: "#8a5a00", fontSize: 14, margin: 0 }}>
            {checks.duplicates.length > 0 && <>Duplicates: {checks.duplicates.join(", ")}. </>}
            {checks.gaps.length > 0 && <>Missing numbers: {checks.gaps.slice(0, 8).join(", ")}{checks.gaps.length > 8 ? "…" : ""}</>}
          </p>}
        </>}

        {sel && <div style={{ borderTop: "1px solid #ececec", paddingTop: 10 }}>
          <h3>{sel.id}</h3>
          <p style={{ margin: "4px 0" }}>{sel.name}</p>
          <p style={{ margin: "4px 0" }}>Stage {sel.stage + 1} of {stages.length} · {stages[sel.stage]}</p>
          <p className={`light-word ${sel.light}`} style={{ margin: "4px 0", fontWeight: 700 }}>{lightWords[sel.light]}</p>
          <div className="map-row" style={{ margin: "8px 0 0" }}>
            <Link className="map-btn" href={`/workflow#${encodeURIComponent(sel.id)}`} style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Open</Link>
            <a className="map-btn plain" href={`/report/${encodeURIComponent(sel.id)}`} target="_blank" rel="noreferrer" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Report</a>
            <button className="map-btn plain" onClick={() => setMoving(moving === sel.id ? null : sel.id)}>{moving === sel.id ? "Cancel move" : "Move"}</button>
          </div>
          {moving === sel.id && <p className="muted" style={{ fontSize: 14 }}>Click the new spot on the drawing.</p>}
        </div>}

        {message && <p role="status" style={{ fontWeight: 600, margin: 0 }}>{message}</p>}
      </aside>
    </div>
  </main>;
}
