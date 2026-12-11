"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { viewAspect, type Box, type Rotation } from "@/lib/crop";

type RenderTask = { cancel: () => void; promise: Promise<void> };
type Pdfjs = typeof import("pdfjs-dist");

// Loads pdf.js once, with its worker.
let pdfjsPromise: Promise<Pdfjs> | null = null;
export function loadPdfjs(): Promise<Pdfjs> {
  pdfjsPromise ??= import("pdfjs-dist").then((pdfjs) => {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
    return pdfjs;
  });
  return pdfjsPromise;
}
export const documentUrl = (documentId: string) => `/api/documents/file?id=${encodeURIComponent(documentId)}`;

// Largest canvas we draw (pixels), so big sheets work on phones and tablets too.
const maxPixels = 16_000_000;

// Shows one page of an uploaded drawing (PDF) or an image, fitted to its container's width.
// With crop (fractions of the sheet) only that part shows, drawn sharp; rotate turns it.
// Children are drawn on top, in a layer that uses fractions of the view (0–1) for positions,
// so marks stay in place at any size. Give it a key of document + page so a new page starts fresh.
export default function DrawingView({ documentId, fileName, page = 1, crop = null, rotate = 0, children, onSize }: {
  documentId: string; fileName: string; page?: number; crop?: Box | null; rotate?: Rotation; children?: ReactNode; onSize?: (sheetAspect: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [aspect, setAspect] = useState<number | null>(null);
  const [problem, setProblem] = useState("");
  const src = documentUrl(documentId);
  const isPdf = /\.pdf$/i.test(fileName);
  const cropKey = crop ? `${crop.x},${crop.y},${crop.w},${crop.h}` : "";
  // Kept in a ref so a new callback from the parent doesn't redraw the drawing.
  const sizeCallback = useRef(onSize);
  useEffect(() => {
    sizeCallback.current = onSize;
  }, [onSize]);

  useEffect(() => {
    let stopped = false;
    let cleanup = () => {};
    const c = crop ?? { x: 0, y: 0, w: 1, h: 1 };
    const turned = rotate === 90 || rotate === 270;
    // Draws the cropped source onto the visible canvas, turned as asked.
    const paint = (source: CanvasImageSource, sw: number, sh: number) => {
      const out = canvas.current;
      if (!out) return;
      out.width = Math.round(turned ? sh : sw);
      out.height = Math.round(turned ? sw : sh);
      const g = out.getContext("2d")!;
      g.save();
      g.translate(out.width / 2, out.height / 2);
      g.rotate((rotate * Math.PI) / 180);
      g.drawImage(source, -sw / 2, -sh / 2, sw, sh);
      g.restore();
    };
    (async () => {
      try {
        const el = box.current;
        if (!el) return;
        const wantWide = el.clientWidth * Math.min(window.devicePixelRatio, 2) * 2;
        if (isPdf) {
          const pdfjs = await loadPdfjs();
          const task = pdfjs.getDocument({ url: src, disableRange: true, disableStream: true });
          let rendering: RenderTask | null = null;
          cleanup = () => {
            rendering?.cancel();
            void task.destroy();
          };
          const pdf = await task.promise;
          if (stopped) return;
          if (page > pdf.numPages) throw new Error(`This PDF has ${pdf.numPages} page${pdf.numPages === 1 ? "" : "s"}.`);
          const p = await pdf.getPage(page);
          const base = p.getViewport({ scale: 1 });
          const cw = c.w * base.width, ch = c.h * base.height;
          // Sharp enough to zoom in, without going past what a phone can draw.
          const scale = Math.min(wantWide / (turned ? ch : cw), Math.sqrt(maxPixels / (cw * ch)), 12);
          const viewport = p.getViewport({ scale, offsetX: -c.x * base.width * scale, offsetY: -c.y * base.height * scale });
          const work = document.createElement("canvas");
          work.width = Math.round(cw * scale);
          work.height = Math.round(ch * scale);
          rendering = p.render({ canvas: work, viewport });
          await rendering.promise;
          if (stopped) return;
          paint(work, work.width, work.height);
          setAspect(viewAspect(base.width / base.height, crop, rotate));
          sizeCallback.current?.(base.width / base.height);
        } else {
          const img = new Image();
          img.src = src;
          await img.decode();
          if (stopped) return;
          const sx = c.x * img.naturalWidth, sy = c.y * img.naturalHeight, sw = c.w * img.naturalWidth, sh = c.h * img.naturalHeight;
          const k = Math.min(1, Math.sqrt(maxPixels / (sw * sh)));
          const work = document.createElement("canvas");
          work.width = Math.round(sw * k);
          work.height = Math.round(sh * k);
          work.getContext("2d")!.drawImage(img, sx, sy, sw, sh, 0, 0, work.width, work.height);
          paint(work, work.width, work.height);
          setAspect(viewAspect(img.naturalWidth / img.naturalHeight, crop, rotate));
          sizeCallback.current?.(img.naturalWidth / img.naturalHeight);
        }
      } catch (error) {
        if (stopped || (error as { name?: string })?.name === "RenderingCancelledException") return;
        setProblem(error instanceof Error && /page/.test(error.message) ? error.message : "This drawing could not be shown. Check that file storage allows this site (README: CORS).");
      }
    })();
    return () => {
      stopped = true;
      cleanup();
    };
    // crop is compared by value (cropKey), not by object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, page, isPdf, cropKey, rotate]);

  return <div ref={box} className="drawing-view" style={{ position: "relative", width: "100%", aspectRatio: aspect ? String(aspect) : undefined, minHeight: aspect ? undefined : 200 }}>
    <canvas ref={canvas} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
    {!aspect && !problem && <p style={{ position: "absolute", inset: 0, margin: 0, padding: 16, color: "#5b5b60" }}>Loading drawing…</p>}
    {problem && <p style={{ position: "absolute", inset: 0, margin: 0, padding: 16, color: "#971f30" }}>{problem}</p>}
    {aspect && <div style={{ position: "absolute", inset: 0 }}>{children}</div>}
  </div>;
}
