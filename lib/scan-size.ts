// Overall size of a scan, from its vertex positions (metres, as ARKit writes them).
// With a scale check (tape vs scan), the size is corrected by that ratio.
export type ScanSize = { widthMm: number; heightMm: number; depthMm: number; corrected: boolean };

export function scanSize(positions: ArrayLike<number>, refTapeMm?: number | null, refScanMm?: number | null): ScanSize | null {
  if (positions.length < 3) return null;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < positions.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      const v = positions[i + a];
      if (!Number.isFinite(v)) continue;
      if (v < min[a]) min[a] = v;
      if (v > max[a]) max[a] = v;
    }
  }
  if (![0, 1, 2].every((a) => Number.isFinite(min[a]))) return null;
  const corrected = !!refTapeMm && !!refScanMm && refTapeMm > 0 && refScanMm > 0;
  const k = 1000 * (corrected ? refTapeMm! / refScanMm! : 1);
  const mm = (a: number) => Math.round((max[a] - min[a]) * k);
  // ARKit: y is up, so x = width, y = height, z = depth.
  return { widthMm: mm(0), heightMm: mm(1), depthMm: mm(2), corrected };
}
