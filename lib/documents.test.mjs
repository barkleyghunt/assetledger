import { test } from "node:test";
import assert from "node:assert/strict";
import { DocumentInputError, documentInput, markCurrent, mayIssue } from "./documents.ts";

test("document details are checked and tidied", () => {
  assert.deepEqual(documentInput({ kind: "drawing", title: "  South   elevation ", reference: "A-301", revision: "3", fileName: "A-301.pdf" }),
    { kind: "drawing", title: "South elevation", reference: "A-301", revision: "3", fileName: "A-301.pdf" });
  assert.throws(() => documentInput({ kind: "photo", title: "x", fileName: "a.pdf" }), DocumentInputError);
  assert.throws(() => documentInput({ kind: "drawing", title: "  ", fileName: "a.pdf" }), /Title is required/);
  assert.throws(() => documentInput({ kind: "drawing", title: "x".repeat(201), fileName: "a.pdf" }), /too long/);
});

test("the newest revision of a sheet is current; unnumbered documents always are", () => {
  const docs = [
    { id: "1", kind: "drawing", reference: "A-301", uploadedAt: "2026-11-01T00:00:00Z" },
    { id: "2", kind: "drawing", reference: "a-301", uploadedAt: "2026-12-01T00:00:00Z" },
    { id: "3", kind: "specification", reference: "A-301", uploadedAt: "2026-10-01T00:00:00Z" },
    { id: "4", kind: "report", reference: "", uploadedAt: "2026-09-01T00:00:00Z" },
  ];
  assert.deepEqual(markCurrent(docs).map((d) => [d.id, d.current]), [["1", false], ["2", true], ["3", true], ["4", true]]);
});

test("only the consultant replaces a consultant-issued drawing or spec; reports are open to all", () => {
  const issued = [{ kind: "drawing", reference: "A-301", role: "Consultant" }];
  assert.match(mayIssue("Contractor", "drawing", "a-301", issued), /consultant issued/);
  assert.equal(mayIssue("Consultant", "drawing", "A-301", issued), null);
  assert.equal(mayIssue("Contractor", "drawing", "A-302", issued), null);
  assert.equal(mayIssue("Contractor", "report", "A-301", [{ kind: "report", reference: "A-301", role: "Consultant" }]), null);
});
