import { Directory, File } from "expo-file-system";
import { listDefects, listScans } from "./db";

// Photos taken on this phone for one element: defect photos first, then photo-set pictures.
// The element list shows the first one; the element page shows them all, swipeable.
export function elementPhotos(elementId: string, limit = 24): string[] {
  const out: string[] = [];
  for (const d of listDefects(elementId)) {
    if (d.photoUri) out.push(d.photoUri);
  }
  for (const s of listScans(elementId)) {
    if (s.method !== "photo-set" || out.length >= limit) continue;
    try {
      const dir = new Directory(s.fileUri);
      if (!dir.exists) continue;
      const files = dir.list().filter((f): f is File => f instanceof File && /\.jpe?g$/i.test(f.name));
      files.sort((a, b) => a.name.localeCompare(b.name));
      out.push(...files.map((f) => f.uri));
    } catch {
      // A missing folder just means no photos to show.
    }
  }
  return out.slice(0, limit);
}
