"use client";

import { useEffect, useRef, useState } from "react";
import type { Element } from "./workflow-model";

type Marker = { id: number; x: number; y: number; size: number; color: "red" | "amber" | "green"; note: string };
const labels = { red: "Repair needed", amber: "Question", green: "Reviewed area" };
const statuses = { red: "Red · Full-Stop", amber: "Amber · Action / question", green: "Green · Passed" };
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export default function PhotoMarkup({ element }: { element: Element }) {
  const [photo, setPhoto] = useState("");
  const [markers, setMarkers] = useState<Marker[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState("");
  const board = useRef<HTMLDivElement>(null);
  const serial = useRef(0);
  const drag = useRef<{ id: number; dx: number; dy: number } | null>(null);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);
  const active = markers.find(marker => marker.id === selected);
  function update(patch: Partial<Marker>) {
    setMarkers(items => items.map(item => item.id === selected ? { ...item, ...patch } : item));
  }
  return <section className="photo-markup" aria-label="Photo markup">
    <h3>Photo markup</h3>
    <p className="hint">Local preview only. Photos and markers are not uploaded or saved. Markers do not approve or release the asset.</p>
    <label className="field-label">Choose a photo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
      const file = event.target.files?.[0];
      if (!file) return;
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) { setError("Choose a JPG, PNG or WebP photo under 20 MB."); return; }
      setError(""); setPhoto(URL.createObjectURL(file)); setMarkers([]); setSelected(null);
    }} /></label>
    {error && <p role="alert">{error}</p>}
    {photo && <>
      <div className="flow-actions" aria-label="Insert a marker">{(["red", "amber", "green"] as const).map(color => <button key={color} className={`marker-insert ${color}`} onClick={() => {
        const id = ++serial.current; setMarkers(items => [...items, { id, color, x: 50, y: 50, size: 24, note: "" }]); setSelected(id);
      }}>+ {labels[color]}</button>)}</div>
      <p className="hint">Select a circle and drag it. Use arrow keys to move it, or + / − to resize.</p>
      <div ref={board} className="markup-board" onPointerMove={event => {
        const moving = drag.current; const rect = board.current?.getBoundingClientRect();
        if (!moving || !rect) return;
        setMarkers(items => items.map(item => item.id === moving.id ? { ...item, x: clamp((event.clientX - rect.left) / rect.width * 100 - moving.dx, item.size / 2, 100 - item.size / 2), y: clamp((event.clientY - rect.top) / rect.height * 100 - moving.dy, item.size / 2, 100 - item.size / 2) } : item));
      }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
        {/* User-selected local image; its original file is never modified. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo} alt={`${element.id} local inspection photo`} draggable={false} onError={() => setError("This photo could not be opened. Please choose another image.")} />
        <span className={`photo-asset-status signal ${element.light}`}>Asset: {statuses[element.light]}</span>
        {markers.map(marker => <button key={marker.id} type="button" aria-label={`${labels[marker.color]} marker ${marker.id}`} aria-pressed={selected === marker.id} className={`photo-marker ${marker.color} ${selected === marker.id ? "selected" : ""}`} style={{ left: `${marker.x}%`, top: `${marker.y}%`, width: `${marker.size}%`, height: `${marker.size}%` }} onClick={() => setSelected(marker.id)} onPointerDown={event => {
          const rect = board.current!.getBoundingClientRect(); setSelected(marker.id); drag.current = { id: marker.id, dx: (event.clientX - rect.left) / rect.width * 100 - marker.x, dy: (event.clientY - rect.top) / rect.height * 100 - marker.y }; event.currentTarget.setPointerCapture(event.pointerId);
        }} onKeyDown={event => {
          const delta = event.shiftKey ? 5 : 1;
          const changes: Partial<Marker> = {};
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") changes.x = clamp(marker.x + (event.key === "ArrowLeft" ? -delta : delta), marker.size / 2, 100 - marker.size / 2);
          else if (event.key === "ArrowUp" || event.key === "ArrowDown") changes.y = clamp(marker.y + (event.key === "ArrowUp" ? -delta : delta), marker.size / 2, 100 - marker.size / 2);
          else if (["+", "=", "-"].includes(event.key)) changes.size = clamp(marker.size + (event.key === "-" ? -2 : 2), 8, Math.min(70, marker.x * 2, (100 - marker.x) * 2, marker.y * 2, (100 - marker.y) * 2));
          else return;
          event.preventDefault(); setMarkers(items => items.map(item => item.id === marker.id ? { ...item, ...changes } : item));
        }}><span>{marker.id}</span></button>)}
      </div>
      {active && <div className="marker-controls">
        <strong>Marker {active.id} · {labels[active.color]}</strong>
        <div className="flow-actions"><button onClick={() => update({ size: Math.max(8, active.size - 2) })}>− Smaller</button><button onClick={() => update({ size: Math.min(70, active.size + 2, active.x * 2, (100-active.x)*2, active.y*2, (100-active.y)*2) })}>+ Larger</button><button onClick={() => { setMarkers(items => items.filter(item => item.id !== selected)); setSelected(null); }}>Remove marker</button></div>
        <label className="field-label">Marker size<input type="range" min={8} max={Math.min(70, active.x*2, (100-active.x)*2, active.y*2, (100-active.y)*2)} value={active.size} onChange={event => update({ size: Number(event.target.value) })} /></label>
        <label className="field-label">Repair instruction or question<textarea value={active.note} maxLength={2000} rows={2} onChange={event => update({ note: event.target.value })} placeholder="Describe this marked area…" /></label>
      </div>}
    </>}
  </section>;
}
