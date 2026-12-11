// Roll-ups for the live project view: how each area stands, from its elements and flags.
export type Light = "red" | "amber" | "green";
export type LiveElement = { id: string; name: string; light: Light; stage: number; turn: "Contractor" | "Consultant" | null };
export type LivePosition = { elementId: string; areaCode: string; x: number; y: number };
export type LiveFlag = { id: number; on: string; status: "Open" | "Closed"; role: string };
export type AreaSummary = { red: number; amber: number; green: number; flags: number; mine: number; worst: Light | "none" };

// An area is as bad as its worst element or any open flag on it. "mine" counts elements
// waiting on this person's role, plus open flags the other side raised.
export function summarise(code: string, elements: LiveElement[], positions: LivePosition[], flags: LiveFlag[], role: string): AreaSummary {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const here = positions.filter((p) => p.areaCode === code).map((p) => byId.get(p.elementId)).filter((e): e is LiveElement => !!e);
  const open = flags.filter((f) => f.status === "Open" && f.on === code);
  const count = (l: Light) => here.filter((e) => e.light === l).length;
  const s = { red: count("red"), amber: count("amber"), green: count("green"), flags: open.length, mine: here.filter((e) => e.turn === role).length + open.filter((f) => f.role !== role).length };
  const worst: AreaSummary["worst"] = s.red || s.flags ? "red" : s.amber ? "amber" : s.green ? "green" : "none";
  return { ...s, worst };
}

// Whole-project totals: every element, placed on a drawing or not (a stopped element must never
// be hidden), and every open flag. unplacedRed says how many stopped ones aren't on a drawing.
export function projectTotals(elements: LiveElement[], positions: LivePosition[], flags: LiveFlag[], role: string) {
  const placed = new Set(positions.map((p) => p.elementId));
  const open = flags.filter((f) => f.status === "Open");
  const unplaced = elements.filter((e) => !placed.has(e.id));
  return {
    red: elements.filter((e) => e.light === "red").length, amber: elements.filter((e) => e.light === "amber").length, green: elements.filter((e) => e.light === "green").length,
    flags: open.length, mine: elements.filter((e) => e.turn === role).length + open.filter((f) => f.role !== role).length,
    unplaced: unplaced.length, unplacedRed: unplaced.filter((e) => e.light === "red").length,
  };
}
