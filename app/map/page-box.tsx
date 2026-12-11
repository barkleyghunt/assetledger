"use client";

import { useEffect, useRef, useState } from "react";
import { documentUrl, loadPdfjs } from "@/components/drawing-view";

type Thumb = { page: number; url: string; sheet: string };
// Sheet numbers like HS-5, A-301 or S2.1, read from the title block (bottom right of the page).
const sheetPattern = /^[A-Z]{1,3}-?\d{1,3}(\.\d{1,2})?$/;

// Picks a page of a drawing set. For a PDF, every page shows as a small picture in a strip you
// can scroll, labelled with its sheet number when the title block has one; click to pick.
// Otherwise (images, or while loading) a page box that can be cleared and retyped freely.
export default function PageBox({ documentId, fileName, value, onChange }: { documentId: string | null; fileName?: string; value: number; onChange: (page: number) => void }) {
  const [thumbs, setThumbs] = useState<Thumb[] | null>(null);
  const [total, setTotal] = useState(0);
  const [text, setText] = useState(String(value));
  const strip = useRef<HTMLDivElement>(null);
  const isPdf = !!fileName && /\.pdf$/i.test(fileName);

  useEffect(() => {
    if (!documentId || !isPdf) return;
    let stopped = false;
    let destroy = () => {};
    void loadPdfjs().then(async (pdfjs) => {
      const task = pdfjs.getDocument({ url: documentUrl(documentId), disableRange: true, disableStream: true });
      destroy = () => void task.destroy();
      const pdf = await task.promise;
      if (stopped) return;
      setTotal(pdf.numPages);
      const done: Thumb[] = [];
      // One page at a time, so the strip fills in as it goes.
      for (let n = 1; n <= Math.min(pdf.numPages, 200) && !stopped; n++) {
        const p = await pdf.getPage(n);
        const base = p.getViewport({ scale: 1 });
        const viewport = p.getViewport({ scale: 220 / base.width });
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        await p.render({ canvas, viewport }).promise;
        const text = await p.getTextContent();
        let sheet = "";
        for (const i of text.items) {
          if (!("str" in i)) continue;
          const [x, y] = base.convertToViewportPoint(i.transform[4], i.transform[5]);
          if (x / base.width > 0.75 && y / base.height > 0.75 && sheetPattern.test(i.str.trim())) sheet = i.str.trim();
        }
        done.push({ page: n, url: canvas.toDataURL("image/jpeg", 0.7), sheet });
        if (!stopped) setThumbs([...done]);
      }
    }).catch(() => undefined);
    return () => {
      stopped = true;
      destroy();
    };
  }, [documentId, isPdf]);

  // Keep the chosen page in view in the strip.
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>(`[data-page="${value}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [value, thumbs?.length]);

  if (isPdf && thumbs) {
    return <div className="page-strip-wrap">
      <span className="page-strip-label">Page {value} of {total}{thumbs.find((t) => t.page === value)?.sheet ? ` · ${thumbs.find((t) => t.page === value)!.sheet}` : ""}</span>
      <div ref={strip} className="page-strip" role="listbox" aria-label="Pages of the drawing set">
        {thumbs.map((t) => <button type="button" key={t.page} data-page={t.page} role="option" aria-selected={t.page === value}
          className={`page-thumb ${t.page === value ? "selected" : ""}`} onClick={() => onChange(t.page)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={t.url} alt={`Page ${t.page}${t.sheet ? `, sheet ${t.sheet}` : ""}`} />
          <span>{t.sheet || `Page ${t.page}`}</span>
        </button>)}
        {thumbs.length < total && <span className="page-thumb loading">Loading pages…</span>}
      </div>
    </div>;
  }
  return <label>Page
    <input inputMode="numeric" value={text} style={{ width: 90 }} onChange={(e) => {
      setText(e.target.value);
      const n = Number(e.target.value);
      if (Number.isInteger(n) && n >= 1 && n <= 2000) onChange(n);
    }} />
  </label>;
}
