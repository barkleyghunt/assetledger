"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

// Shows one page of an uploaded drawing (PDF) or an image, fitted to its container's width.
// Children are drawn on top, in a layer that uses fractions of the drawing (0–1) for positions,
// so marks stay in place at any size.
export default function DrawingView({ documentId, fileName, page = 1, children, onSize }: {
  documentId: string; fileName: string; page?: number; children?: ReactNode; onSize?: (aspect: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [aspect, setAspect] = useState<number | null>(null);
  const [problem, setProblem] = useState("");
  const src = `/api/documents/file?id=${encodeURIComponent(documentId)}`;
  const isPdf = /\.pdf$/i.test(fileName);

  useEffect(() => {
    if (!isPdf) return;
    let stopped = false;
    let cleanup = () => {};
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
        const task = pdfjs.getDocument({ url: src, disableRange: true, disableStream: true });
        cleanup = () => void task.destroy();
        const pdf = await task.promise;
        if (stopped) return;
        if (page > pdf.numPages) throw new Error(`This PDF has ${pdf.numPages} page${pdf.numPages === 1 ? "" : "s"}.`);
        const p = await pdf.getPage(page);
        const base = p.getViewport({ scale: 1 });
        const el = box.current;
        const c = canvas.current;
        if (stopped || !el || !c) return;
        // Render sharp enough to zoom in a little: container width × screen density × 2, capped.
        const scale = Math.min((el.clientWidth * Math.min(window.devicePixelRatio, 2) * 2) / base.width, 6);
        const viewport = p.getViewport({ scale });
        c.width = Math.round(viewport.width);
        c.height = Math.round(viewport.height);
        await p.render({ canvas: c, viewport }).promise;
        if (stopped) return;
        setAspect(base.width / base.height);
        onSize?.(base.width / base.height);
      } catch (error) {
        if (!stopped) setProblem(error instanceof Error && /page/.test(error.message) ? error.message : "This drawing could not be shown. Check that file storage allows this site (README: CORS).");
      }
    })();
    return () => {
      stopped = true;
      cleanup();
    };
  }, [src, page, isPdf, onSize]);

  return <div ref={box} className="drawing-view" style={{ position: "relative", width: "100%", aspectRatio: aspect ? String(aspect) : undefined, minHeight: aspect ? undefined : 200 }}>
    {isPdf
      ? <canvas ref={canvas} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
      // eslint-disable-next-line @next/next/no-img-element
      : <img src={src} alt="" draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }} onLoad={(e) => { const a = e.currentTarget.naturalWidth / e.currentTarget.naturalHeight; setAspect(a); onSize?.(a); }} onError={() => setProblem("This image could not be shown.")} />}
    {!aspect && !problem && <p style={{ position: "absolute", inset: 0, margin: 0, padding: 16, color: "#5b5b60" }}>Loading drawing…</p>}
    {problem && <p style={{ position: "absolute", inset: 0, margin: 0, padding: 16, color: "#971f30" }}>{problem}</p>}
    {aspect && <div style={{ position: "absolute", inset: 0 }}>{children}</div>}
  </div>;
}
