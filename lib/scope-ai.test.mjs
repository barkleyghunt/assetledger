import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPrompt, draftPrompt, parseCheck, parseDraft } from "./scope-ai.ts";

test("the draft prompt names the element and each source with what applies", () => {
  const p = draftPrompt({ id: "S08", name: "Panel S08 · detail 2/HS-8", location: "South elevation" }, [{ title: "HS-8 Typical sections (rev IFC)", detail: "detail 2", text: "[Page 1] SPANDREL PANEL CAGE ..." }]);
  assert.match(p, /S08 — Panel S08/);
  assert.match(p, /Document 1: HS-8 Typical sections \(rev IFC\) — applies here: detail 2/);
});

test("draft answers are cleaned: empty and over-long lines dropped or trimmed, at most 40", () => {
  const d = parseDraft({ lines: [{ topic: "Cage", requirement: " 4 vertical HSS, banded ", ref: "2/HS-8" }, { requirement: "" }, "junk", ...Array.from({ length: 50 }, (_, i) => ({ requirement: `r${i}` }))], note: 5 });
  assert.equal(d.lines[0].requirement, "4 vertical HSS, banded");
  assert.equal(d.lines.length, 40);
  assert.equal(d.note, "");
  assert.deepEqual(parseDraft(null), { lines: [], note: "" });
});

test("check answers: unknown verdicts count as unclear; findings keep their reference", () => {
  const c = parseCheck({ verdict: "outside", findings: [{ text: "Proposes replacement stone; scope allows lime mortar repair only.", ref: "04 43 00 §3.4" }, { text: "" }] });
  assert.equal(c.verdict, "outside");
  assert.deepEqual(c.findings, [{ text: "Proposes replacement stone; scope allows lime mortar repair only.", ref: "04 43 00 §3.4" }]);
  assert.equal(parseCheck({ verdict: "maybe" }).verdict, "unclear");
  assert.match(checkPrompt({ id: "S08", name: "Panel" }, [{ topic: "Repair", requirement: "Lime mortar only", ref: "§3.4" }], "Dutchman repair"), /1\. Repair: Lime mortar only \[§3\.4\]/);
});
