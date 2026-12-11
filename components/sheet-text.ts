"use client";

import { documentUrl, loadPdfjs } from "./drawing-view";
import type { TextItem } from "@/lib/drawing-labels";

// The text on one PDF page, each piece with its centre as fractions of the sheet (0–1).
export async function readSheetText(documentId: string, page: number): Promise<TextItem[]> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ url: documentUrl(documentId), disableRange: true, disableStream: true });
  try {
    const pdf = await task.promise;
    const p = await pdf.getPage(page);
    const vp = p.getViewport({ scale: 1 });
    const content = await p.getTextContent();
    return content.items.flatMap((i) => {
      if (!("str" in i) || !i.str.trim()) return [];
      const [x, y] = vp.convertToViewportPoint(i.transform[4] + i.width / 2, i.transform[5] + i.height / 2);
      return [{ str: i.str, x: x / vp.width, y: y / vp.height }];
    });
  } finally {
    void task.destroy();
  }
}
