"use client";

import { useState } from "react";
import CopyScope from "./copy-scope";
import type { Element, Role, ScopeLine } from "./workflow-model";
import type { Op } from "./workflow-ops";

type Check = { verdict: "within" | "outside" | "unclear"; findings: { text: string; ref: string }[] };
const blankLine: ScopeLine = { topic: "", requirement: "", ref: "" };
const verdictWords = { within: "Within scope", outside: "Outside the confirmed scope", unclear: "The scope doesn't say" };

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Something went wrong.");
  return data;
}

// The approved scope for this element, and a check of work against it. AI can draft the card
// from the linked sheets and specs; people edit it; only the consultant confirms it.
// The page keys it by element, so another element starts clean.
export default function ScopeCard({ element, elements, role, send }: { element: Element; elements: Element[]; role: Role; send: (op: Op) => Promise<string | null> }) {
  const scope = element.scope;
  const copies = elements.filter((e) => e.scope?.copiedFrom === element.id && e.scope.status === "Draft").map((e) => e.id);
  const [editing, setEditing] = useState<{ lines: ScopeLine[]; note: string; ai: boolean; sources?: string[]; truncated?: boolean } | null>(null);
  const [entry, setEntry] = useState("");
  const [check, setCheck] = useState<Check | null>(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");

  async function work(label: string, run: () => Promise<void>) {
    setBusy(label);
    setMessage("");
    try {
      await run();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  const draftWithAi = () => work("draft", async () => {
    const d = await post("/api/scope/draft", { elementId: element.id });
    setEditing({ lines: d.lines.length ? d.lines : [blankLine], note: d.note, ai: true, sources: d.sources, truncated: d.truncated });
    if (!d.lines.length) setMessage("The AI found nothing about this element in the linked documents. Write the scope by hand, or link more sections.");
  });
  const save = () => work("save", async () => {
    const error = await send({ op: "setScope", id: element.id, lines: editing!.lines, note: editing!.note, aiAssisted: editing!.ai });
    if (error) throw new Error(error);
    setEditing(null);
    setMessage(role === "Consultant" ? "Saved as a draft. Confirm it when it's right." : "Saved. The consultant has been asked to confirm it.");
  });
  const confirm = () => work("confirm", async () => {
    const error = await send({ op: "confirmScope", id: element.id });
    if (error) throw new Error(error);
    setMessage("Scope confirmed. Work on this element is now checked against it.");
  });
  const confirmCopies = () => work("copies", async () => {
    const error = await send({ op: "confirmScopes", ids: copies });
    if (error) throw new Error(error);
    setMessage(`Scope confirmed on ${copies.length} copied element${copies.length === 1 ? "" : "s"}.`);
  });
  const runCheck = () => work("check", async () => setCheck(await post("/api/scope/check", { elementId: element.id, text: entry })));
  const ask = () => work("ask", async () => {
    const summary = `Scope check: "${entry.trim().slice(0, 600)}" — ${verdictWords[check!.verdict]}. ${check!.findings.map((f) => `${f.text}${f.ref ? ` [${f.ref}]` : ""}`).join(" ")}`.slice(0, 1900);
    const error = await send({ op: "transition", type: "question", id: element.id, text: summary });
    if (error) throw new Error(error);
    setMessage("Sent to the consultant as a question.");
  });

  return <section className="scope-card">
    <h3>Approved scope</h3>
    {!scope && !editing && <p className="hint">No scope card yet. It lists what may be done to this element, each line pointing to its sheet or spec clause.</p>}
    {scope && !editing && <>
      <p className={`scope-status ${scope.status === "Confirmed" ? "ok" : "wait"}`}>
        {scope.status === "Confirmed" ? `Confirmed by ${scope.confirmedBy ?? "the consultant"}` : "Draft · waiting for the consultant to confirm"}
        {scope.copiedFrom && <span className="hint"> · copied from {scope.copiedFrom}</span>}
        {scope.aiAssisted && <span className="hint"> · drafted with AI, checked by {scope.draftedBy ?? scope.draftedRole}</span>}
      </p>
      <table className="scope-table"><tbody>{scope.lines.map((l, i) => <tr key={i}><td>{l.topic}</td><td>{l.requirement}</td><td className="ref">{l.ref}</td></tr>)}</tbody></table>
      {scope.note && <p className="hint">Note: {scope.note}</p>}
    </>}

    {editing && <div className="scope-edit">
      {editing.ai && <p className="hint">Drafted by AI from {editing.sources?.join(", ")}{editing.truncated ? " (long documents were cut short)" : ""}. Check every line against the documents before saving.</p>}
      {editing.lines.map((l, i) => <div key={i} className="scope-row">
        <input aria-label="Topic" placeholder="Topic" value={l.topic} maxLength={80} onChange={(e) => setEditing({ ...editing, lines: editing.lines.map((x, j) => (j === i ? { ...x, topic: e.target.value } : x)) })} />
        <textarea aria-label="Requirement" placeholder="What is approved" value={l.requirement} maxLength={600} onChange={(e) => setEditing({ ...editing, lines: editing.lines.map((x, j) => (j === i ? { ...x, requirement: e.target.value } : x)) })} />
        <input aria-label="Reference" placeholder="Sheet/detail or spec clause" value={l.ref} maxLength={120} onChange={(e) => setEditing({ ...editing, lines: editing.lines.map((x, j) => (j === i ? { ...x, ref: e.target.value } : x)) })} />
        <button type="button" className="text-button" aria-label="Remove line" onClick={() => setEditing({ ...editing, lines: editing.lines.filter((_, j) => j !== i) })}>Remove</button>
      </div>)}
      <button type="button" className="text-button" onClick={() => setEditing({ ...editing, lines: [...editing.lines, blankLine] })}>+ Add line</button>
      <textarea aria-label="Note" placeholder="Note (anything unclear or conflicting)" value={editing.note} maxLength={2000} onChange={(e) => setEditing({ ...editing, note: e.target.value })} />
      <div className="scope-actions">
        <button className="primary" disabled={!!busy || !editing.lines.some((l) => l.requirement.trim())} onClick={save}>Save draft</button>
        <button className="secondary" onClick={() => setEditing(null)}>Cancel</button>
      </div>
    </div>}

    {!editing && <div className="scope-actions">
      <button className="secondary" disabled={!!busy} onClick={draftWithAi}>{busy === "draft" ? "Reading the documents…" : scope ? "Redraft with AI" : "Draft with AI"}</button>
      <button className="secondary" disabled={!!busy} onClick={() => setEditing({ lines: scope?.lines.length ? scope.lines : [blankLine], note: scope?.note ?? "", ai: false })}>{scope ? "Edit" : "Write by hand"}</button>
      {role === "Consultant" && scope?.status === "Draft" && <button className="primary" disabled={!!busy} onClick={confirm}>Confirm scope</button>}
      {role === "Consultant" && copies.length > 0 && <button className="primary" disabled={!!busy} onClick={confirmCopies} title={copies.join(", ")}>Confirm {copies.length} cop{copies.length === 1 ? "y" : "ies"}</button>}
    </div>}
    {scope && !editing && <CopyScope element={element} elements={elements} role={role} send={send} />}

    {scope?.status === "Confirmed" && !editing && <div className="scope-check">
      <label htmlFor="scope-entry"><strong>Check work against the scope</strong></label>
      <textarea id="scope-entry" value={entry} maxLength={4000} onChange={(e) => { setEntry(e.target.value); setCheck(null); }} placeholder="e.g. Proposed repair: Dutchman in Indiana limestone at the corner" />
      <button className="secondary" disabled={!!busy || !entry.trim()} onClick={runCheck}>{busy === "check" ? "Checking…" : "Check"}</button>
      {check && <div className={`scope-result ${check.verdict}`} role="status">
        <strong>{verdictWords[check.verdict]}</strong>
        <ul>{check.findings.map((f, i) => <li key={i}>{f.text}{f.ref && <span className="ref"> [{f.ref}]</span>}</li>)}</ul>
        <p className="hint">AI advice, not a decision. The confirmed scope and the consultant decide.</p>
        {check.verdict !== "within" && role === "Contractor" && <button className="secondary" disabled={!!busy} onClick={ask}>Ask the consultant</button>}
      </div>}
    </div>}
    {message && <p className="hint" role="status">{message}</p>}
  </section>;
}
