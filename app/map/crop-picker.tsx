"use client";

import { useRef, useState, type PointerEvent } from "react";
import DrawingView from "@/components/drawing-view";
import type { Box, Rotation } from "@/lib/crop";

// Choose the part of a sheet that shows an area: drag a box on the whole sheet, turn it if
// the drawing is set sideways, and check the preview. The sheet itself is never changed.
export default function CropPicker({ documentId, fileName, page, crop, rotate, onChange }: {
  documentId: string; fileName: string; page: number; crop: Box | null; rotate: Rotation; onChange: (crop: Box | null, rotate: Rotation) => void;
}) {
  const [draft, setDraft] = useState<Box | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const point = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1), y: Math.min(Math.max((e.clientY - r.top) / r.height, 0), 1) };
  };
  const shown = draft ?? crop;
  const round = (b: Box): Box => ({ x: +b.x.toFixed(4), y: +b.y.toFixed(4), w: +b.w.toFixed(4), h: +b.h.toFixed(4) });

  return <div className="crop-picker">
    <p className="muted" style={{ fontSize: 14 }}>Drag a box around the part of the sheet that shows this area. The sheet itself isn&apos;t changed.</p>
    <div className="map-plan">
      <DrawingView key={`${documentId}-${page}-whole`} documentId={documentId} fileName={fileName} page={page}>
        <div className="map-layer" role="application" aria-label="Whole sheet. Drag to choose the part for this area."
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); start.current = point(e); setDraft(null); }}
          onPointerMove={(e) => { if (!start.current) return; const p = point(e), s = start.current; setDraft({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) }); }}
          onPointerUp={() => { start.current = null; setDraft((d) => { if (d && d.w > 0.02 && d.h > 0.02) onChange(round(d), rotate); return null; }); }}
          onPointerCancel={() => { start.current = null; setDraft(null); }}>
          {shown && <div className="map-box selected" style={{ left: `${shown.x * 100}%`, top: `${shown.y * 100}%`, width: `${shown.w * 100}%`, height: `${shown.h * 100}%`, pointerEvents: "none" }}><span>Crop</span></div>}
        </div>
      </DrawingView>
    </div>
    <div className="map-row">
      <button type="button" className="map-btn plain" onClick={() => onChange(crop, ((rotate + 90) % 360) as Rotation)}>Turn 90°</button>
      <button type="button" className="map-btn plain" disabled={!crop} onClick={() => onChange(null, rotate)}>Use whole sheet</button>
      <span className="muted" style={{ fontSize: 14 }}>{crop ? "Cropped" : "Whole sheet"}{rotate ? `, turned ${rotate}°` : ""}</span>
    </div>
    {(crop || rotate) ? <>
      <p className="muted" style={{ fontSize: 14, marginTop: 8 }}>Preview</p>
      <div className="map-plan" style={{ maxWidth: 520 }}>
        <DrawingView key={`${documentId}-${page}-${crop ? Object.values(crop).join(",") : "all"}-${rotate}`} documentId={documentId} fileName={fileName} page={page} crop={crop} rotate={rotate} />
      </div>
    </> : null}
  </div>;
}
