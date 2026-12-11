"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import DrawingView from "@/components/drawing-view";
import ZoomPan from "@/components/zoom-pan";
import { boxPageToView, boxViewToPage, inView, pageToView, rotation } from "@/lib/crop";
import type { Area, Box } from "@/lib/areas";
import { projectTotals, summarise, type LiveElement, type LivePosition } from "@/lib/live";
import { stages, type Flag } from "@/app/workflow/workflow-model";
import "./live.css";

type Live = { seq: number; me: { name: string; role: string }; keyPlan: { documentId: string; page: number } | null; areas: Area[]; files: Record<string, string>; elements: LiveElement[]; positions: LivePosition[]; flags: Flag[] };
type Pick = { kind: "element"; id: string } | { kind: "flag"; id: number } | null;
const lightWords = { red: "Stopped", amber: "In progress or waiting", green: "Clear" };
const refreshEvery = 15000;

async function getLive(): Promise<Live> {
  const res = await fetch("/api/live", { cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? "Could not load the project.");
  return body;
}

// The whole project at a glance, live. Level 1: the key plan, each area shaded by its worst
// open issue with counts. Tap an area for level 2: its drawing with every element. Zoom and
// pan like a map. Anyone can flag a general area of concern; the other side is notified.
export default function LivePage() {
  const [data, setData] = useState<Live | null>(null);
  const [problem, setProblem] = useState("");
  const [checked, setChecked] = useState<number | null>(null);
  // The clock is read only in effects and events, never while rendering (it can't be prerendered).
  const [now, setNow] = useState<number | null>(null);
  const [level, setLevel] = useState<string | null>(null);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [mine, setMine] = useState(false);
  const [pick, setPick] = useState<Pick>(null);
  const [flagging, setFlagging] = useState(false);
  const [draft, setDraft] = useState<Box | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const start = useRef<{ x: number; y: number } | null>(null);

  const refresh = useCallback(() => getLive().then((d) => {
    const t = Date.now();
    setData(d);
    setProblem("");
    setChecked(t);
    setNow(t);
  }).catch((e) => setProblem(e.message)), []);
  // Load now, then every 15 seconds while the page is visible, and on return to the tab.
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const tick = () => {
      setNow(Date.now());
      if (document.visibilityState === "visible") void refresh();
    };
    void Promise.resolve().then(refresh);
    timer = setInterval(tick, refreshEvery);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      timer = undefined;
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

  if (!data) return <main className="live"><Link href="/workflow">← Workflow</Link><p>{problem || "Loading the project…"}</p></main>;
  const role = data.me.role;
  const area = level ? data.areas.find((a) => a.code === level) ?? null : null;
  const on = area ? area.code : "PLAN";
  const totals = projectTotals(data.elements, data.positions, data.flags, role);
  const byId = new Map(data.elements.map((e) => [e.id, e]));
  const flagsHere = data.flags.filter((f) => f.on === on && (f.status === "Open" || (pick?.kind === "flag" && pick.id === f.id)));
  const drawing = area ? (area.documentId ? { id: area.documentId, page: area.page } : null) : data.keyPlan ? { id: data.keyPlan.documentId, page: data.keyPlan.page } : null;
  const fileName = drawing ? data.files[drawing.id] : undefined;
  // Areas may show part of a sheet, turned; positions and flags are kept on the whole sheet.
  const crop = area?.crop ?? null, turn = rotation(area?.rotate);
  const toView = (b: Box) => boxPageToView(b, crop, turn);
  const ago = checked && now ? Math.max(0, Math.round((now - checked) / 1000)) : null;
  const picked = pick?.kind === "element" ? byId.get(pick.id) : undefined;
  const pickedFlag = pick?.kind === "flag" ? data.flags.find((f) => f.id === pick.id) : undefined;

  async function send(op: Record<string, unknown>, done: string) {
    setBusy(true);
    setMessage("");
    try {
      let res = await fetch("/api/workflow", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ seq: data!.seq, op }) });
      let body = await res.json().catch(() => ({}));
      // Someone else saved first: try once more on the latest version.
      if (res.status === 409 && typeof body.seq === "number") {
        res = await fetch("/api/workflow", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ seq: body.seq, op }) });
        body = await res.json().catch(() => ({}));
      }
      if (!res.ok) throw new Error(body.error ?? "Not saved.");
      setMessage(done);
      setNote("");
      setDraft(null);
      setFlagging(false);
      await refresh();
      return true;
    } catch (e) {
      setMessage((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const point = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1), y: Math.min(Math.max((e.clientY - r.top) / r.height, 0), 1) };
  };
  const pct = (b: Box) => ({ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });
  const showElement = (e: LiveElement) => (!onlyProblems || e.light !== "green") && (!mine || e.turn === role);

  return <main className="live">
    <div className="live-top">
      <Link href="/workflow" style={{ fontWeight: 600, color: "#1c1c1e" }}>←</Link>
      <h1>Live project view</h1>
      <span className="chip red" aria-label={`${totals.red} stopped`}><span className="n">{totals.red}</span> stopped</span>
      <span className="chip amber"><span className="n">{totals.amber}</span> in progress</span>
      <span className="chip red"><span className="n">{totals.flags}</span> open flags</span>
      <button className="chip" aria-pressed={mine} onClick={() => setMine(!mine)}><span className="n">{totals.mine}</span> waiting on you</button>
      <button className="chip" aria-pressed={onlyProblems} onClick={() => setOnlyProblems(!onlyProblems)}>Only problems</button>
      <button className="chip" aria-pressed={flagging} disabled={!drawing} onClick={() => { setFlagging(!flagging); setDraft(null); setPick(null); }}>⚑ Flag an area</button>
      <span className="live-muted" role="status">{problem ? `Not updating: ${problem}` : ago == null ? "" : ago < 5 ? "Live · just updated" : `Live · updated ${ago}s ago`}</span>
    </div>

    <nav className="crumbs" aria-label="Where you are">
      {area ? <><button onClick={() => { setLevel(null); setPick(null); setDraft(null); }}>Whole project</button><span>›</span><strong>{area.code} · {area.name}</strong></> : <strong>Whole project</strong>}
    </nav>

    {area && area.documentId && !area.primaryBy && <p style={{ background: "#fff4e0", color: "#7a5200", borderRadius: 10, padding: "8px 12px", fontWeight: 600, fontSize: 14, margin: "0 0 10px" }}>Not yet confirmed by the consultant as the primary drawing for {area.code}.</p>}
    <div className="live-grid">
      <div>
        {!drawing || !fileName ? <p className="live-muted" style={{ padding: 20 }}>{area ? "This area has no drawing yet." : "No key plan yet."} Set it up on the <Link href="/map">project map</Link>.</p> :
          <ZoomPan key={`${on}-${drawing.id}-${drawing.page}`}>{(zoom) =>
            <DrawingView key={`${drawing.id}-${drawing.page}-${crop ? Object.values(crop).join(",") : "all"}-${turn}`} documentId={drawing.id} fileName={fileName} page={drawing.page} crop={crop} rotate={turn}>
              {!area && data.areas.filter((a) => a.box).map((a) => {
                const s = summarise(a.code, data.elements, data.positions, data.flags, role);
                if ((onlyProblems && s.worst !== "red" && s.worst !== "amber") || (mine && !s.mine)) return null;
                const parts = [s.red && `${s.red} stopped`, s.amber && `${s.amber} in progress`, s.flags && `${s.flags} flag${s.flags > 1 ? "s" : ""}`].filter(Boolean).join(" · ");
                return <button key={a.code} className={`area-zone ${s.worst}`} style={pct(a.box!)} onClick={() => { setLevel(a.code); setPick(null); }}
                  aria-label={`${a.code} ${a.name}: ${parts || (s.worst === "none" ? "no elements yet" : "all clear")}. Open.`}>
                  <span className="tag" style={{ fontSize: 12 / Math.sqrt(zoom) }}>{a.code}{parts ? ` · ${parts}` : s.worst === "green" ? " · clear" : ""}</span>
                </button>;
              })}
              {area && data.positions.filter((p) => p.areaCode === area.code).map((p) => {
                const e = byId.get(p.elementId);
                const v = pageToView(p, crop, turn);
                if (!e || !showElement(e) || !inView(v)) return null;
                const size = 16 / zoom;
                return <span key={p.elementId}>
                  <button className={`live-dot ${e.light} ${e.turn === role ? "mine" : ""}`} aria-label={`${e.id}, ${lightWords[e.light]}`}
                    style={{ left: `${v.x * 100}%`, top: `${v.y * 100}%`, width: size, height: size, margin: `${-size / 2}px 0 0 ${-size / 2}px`, borderWidth: 2 / zoom }}
                    onClick={() => setPick({ kind: "element", id: e.id })} />
                  {zoom >= 2 && <span className="live-label" style={{ left: `${v.x * 100}%`, top: `${v.y * 100}%`, fontSize: 11 / zoom, padding: `0 ${3 / zoom}px`, transform: `translate(${10 / zoom}px, -50%)` }}>{e.id}</span>}
                </span>;
              })}
              {flagsHere.map((f) => <button key={f.id} className={`flag-zone ${f.status === "Closed" ? "closed" : ""}`} style={pct(toView(f.box))} onClick={() => setPick({ kind: "flag", id: f.id })} aria-label={`Flag: ${f.text}`}><span className="tag" style={{ fontSize: 12 / Math.sqrt(zoom) }}>⚑</span></button>)}
              {draft && <div className="flag-zone" style={pct(draft)} />}
              {flagging && <div className="draw-layer" aria-label="Drag to mark the area of concern"
                onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); start.current = point(e); setDraft(null); }}
                onPointerMove={(e) => { if (!start.current) return; e.stopPropagation(); const p = point(e), s = start.current; setDraft({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) }); }}
                onPointerUp={(e) => { e.stopPropagation(); start.current = null; setDraft((d) => (d && d.w > 0.01 && d.h > 0.01 ? d : null)); }}
                onPointerCancel={() => { start.current = null; }} />}
            </DrawingView>}
          </ZoomPan>}
      </div>

      <aside className="live-side">
        {flagging ? <>
          <h3>Flag an area of concern</h3>
          {!draft ? <p className="live-muted">Drag on the drawing to mark the area. Zoom with scroll or the buttons first if needed.</p> : <>
            <label htmlFor="flag-note"><strong>What&apos;s the concern?</strong></label>
            <textarea id="flag-note" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Cracking in this zone, check before rigging" />
            <button className="live-btn red" disabled={busy || !note.trim()} onClick={() => void send({ op: "raiseFlag", on, box: boxViewToPage(draft, crop, turn), text: note }, "Flag raised. The other side has been notified.")}>Raise flag</button>
          </>}
          <button className="live-btn plain" onClick={() => { setFlagging(false); setDraft(null); }}>Cancel</button>
        </> : picked ? <>
          <h3>{picked.id}</h3>
          <p style={{ margin: 0 }}>{picked.name}</p>
          <p style={{ margin: 0 }}>Stage {picked.stage + 1} of {stages.length} · {stages[picked.stage]}</p>
          <p style={{ margin: 0, fontWeight: 700, color: picked.light === "red" ? "#971f30" : picked.light === "amber" ? "#8a5a00" : "#15803d" }}>{lightWords[picked.light]}{picked.turn ? ` · ${picked.turn === role ? "waiting on you" : `waiting on the ${picked.turn.toLowerCase()}`}` : ""}</p>
          <div style={{ display: "flex", gap: 8 }}>
            <Link className="live-btn" href={`/workflow#${encodeURIComponent(picked.id)}`} style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Open</Link>
            <a className="live-btn plain" href={`/report/${encodeURIComponent(picked.id)}`} target="_blank" rel="noreferrer" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Report</a>
          </div>
        </> : pickedFlag ? <>
          <h3>⚑ Area of concern</h3>
          <p style={{ margin: 0 }}>{pickedFlag.text}</p>
          <p className="live-muted">Raised by {pickedFlag.by ? `${pickedFlag.by} (${pickedFlag.role})` : pickedFlag.role} · {new Date(pickedFlag.at).toLocaleString("en-CA", { timeZone: "America/Toronto", dateStyle: "medium", timeStyle: "short" })}</p>
          {pickedFlag.status === "Open" ? <>
            <label htmlFor="close-note"><strong>Close with a note</strong></label>
            <textarea id="close-note" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="How it was dealt with" />
            <button className="live-btn" disabled={busy || !note.trim()} onClick={() => void send({ op: "closeFlag", id: pickedFlag.id, note }, "Flag closed.").then((ok) => ok && setPick(null))}>Close flag</button>
          </> : <p className="live-muted">Closed by {pickedFlag.closedBy ?? pickedFlag.closedRole}: {pickedFlag.closeNote}</p>}
        </> : <>
          <h3>{area ? `${area.code} · ${area.name}` : "Whole project"}</h3>
          <p className="live-muted">{area ? "Tap an element or a flag for details. Zoom in to read numbers." : "Each area is shaded by its worst open issue. Tap an area to open its drawing."}</p>
          <p className="live-muted">Red: stopped or flagged · Amber: in progress or waiting · Green: clear · Grey: no elements yet. A blue ring marks elements waiting on you.</p>
          {totals.unplacedRed > 0 && <p style={{ margin: 0, color: "#971f30", fontWeight: 700 }}>{totals.unplacedRed} stopped element{totals.unplacedRed === 1 ? " isn't" : "s aren't"} on any drawing. Open the workflow to see {totals.unplacedRed === 1 ? "it" : "them"}.</p>}
          {totals.unplaced > 0 && <p className="live-muted">{totals.unplaced} element{totals.unplaced === 1 ? " isn't" : "s aren't"} on a drawing yet. Place {totals.unplaced === 1 ? "it" : "them"} from the <Link href="/map">project map</Link>.</p>}
        </>}
        {message && <p role="status" style={{ margin: 0, fontWeight: 600 }}>{message}</p>}
      </aside>
    </div>
  </main>;
}
