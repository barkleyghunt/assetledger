"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

type View = { s: number; x: number; y: number };
const btn = { minWidth: 44, minHeight: 44, borderRadius: 10, border: "1px solid #d4d4d8", background: "#fff", font: "inherit", fontWeight: 700, fontSize: 20, cursor: "pointer" } as const;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

// Map-style zoom and pan for a drawing: scroll or pinch to zoom, drag to move, +/− and Fit buttons.
// A drag never counts as a click on what's underneath. children receives the zoom level so marks
// can show more detail when zoomed in.
export default function ZoomPan({ children, height = "calc(100vh - 160px)", max = 10 }: { children: (zoom: number) => ReactNode; height?: string; max?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ s: 1, x: 0, y: 0 });
  const live = useRef(view);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: boolean; dist: number; mid: { x: number; y: number } } | null>(null);

  const apply = (v: View) => {
    const el = box.current;
    if (el) {
      // Keep the drawing on screen: it can't be dragged away entirely.
      const w = el.clientWidth, h = el.clientHeight;
      v = { s: v.s, x: clamp(v.x, w * (1 - v.s) - w * 0.5, w * 0.5), y: clamp(v.y, -h * v.s, h * 0.5) };
    }
    live.current = v;
    setView(v);
  };
  // Zoom by a factor around a point in the box (screen pixels).
  const zoomAt = (factor: number, px: number, py: number) => {
    const v = live.current;
    const s = clamp(v.s * factor, 1, max);
    const k = s / v.s;
    apply({ s, x: px - (px - v.x) * k, y: py - (py - v.y) * k });
  };

  const zoomCentre = (factor: number) => {
    const el = box.current;
    if (el) zoomAt(factor, el.clientWidth / 2, el.clientHeight / 2);
  };

  // Re-attached after each render so it always uses the current zoom; cheap.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  const local = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const spread = () => {
    const [a, b] = [...pointers.current.values()];
    return { dist: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };

  return <div ref={box} style={{ position: "relative", height, overflow: "hidden", touchAction: "none", background: "#f4f4f5", borderRadius: 12, userSelect: "none" }}
    onPointerDown={(e) => {
      pointers.current.set(e.pointerId, local(e));
      gesture.current = { moved: false, ...(pointers.current.size === 2 ? spread() : { dist: 0, mid: local(e) }) };
    }}
    onPointerMove={(e) => {
      const before = pointers.current.get(e.pointerId);
      if (!before || !gesture.current) return;
      const now = local(e);
      if (pointers.current.size === 2) {
        pointers.current.set(e.pointerId, now);
        const s = spread();
        if (gesture.current.dist > 0) zoomAt(s.dist / gesture.current.dist, s.mid.x, s.mid.y);
        apply({ ...live.current, x: live.current.x + s.mid.x - gesture.current.mid.x, y: live.current.y + s.mid.y - gesture.current.mid.y });
        gesture.current = { moved: true, ...s };
        return;
      }
      const dx = now.x - before.x, dy = now.y - before.y;
      if (!gesture.current.moved && Math.hypot(now.x - gesture.current.mid.x, now.y - gesture.current.mid.y) < 5) return;
      if (!gesture.current.moved) e.currentTarget.setPointerCapture(e.pointerId);
      gesture.current.moved = true;
      pointers.current.set(e.pointerId, now);
      apply({ ...live.current, x: live.current.x + dx, y: live.current.y + dy });
    }}
    onPointerUp={(e) => {
      pointers.current.delete(e.pointerId);
      // The click that ends a drag is swallowed below; after it, clicks work normally again
      // (including keyboard presses and the zoom buttons).
      if (gesture.current?.moved) setTimeout(() => { if (gesture.current) gesture.current.moved = false; }, 0);
    }}
    onPointerCancel={(e) => pointers.current.delete(e.pointerId)}
    onClickCapture={(e) => {
      if (gesture.current?.moved) {
        gesture.current.moved = false;
        e.stopPropagation();
        e.preventDefault();
      }
    }}>
    <div style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})`, transformOrigin: "0 0", width: "100%" }}>{children(view.s)}</div>
    <div style={{ position: "absolute", right: 12, bottom: 12, display: "flex", flexDirection: "column", gap: 6 }} onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" style={btn} title="Zoom in" aria-label="Zoom in" onClick={() => zoomCentre(1.5)}>+</button>
      <button type="button" style={btn} title="Zoom out" aria-label="Zoom out" onClick={() => zoomCentre(1 / 1.5)}>−</button>
      <button type="button" style={{ ...btn, fontSize: 13 }} title="Show the whole drawing" aria-label="Show the whole drawing" onClick={() => apply({ s: 1, x: 0, y: 0 })}>Fit</button>
    </div>
  </div>;
}
