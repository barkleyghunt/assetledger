"use client";

import { useState } from "react";
import type { Element, Role } from "./workflow-model";
import type { Op } from "./workflow-ops";

type Group = { key: string; label: string; ids: string[] };

// Copy this element's scope card to similar ones: the same detail, sheet, area or panel type.
// One card per panel type saves writing the same scope 60 times.
export default function CopyScope({ element, elements, role, send }: { element: Element; elements: Element[]; role: Role; send: (op: Op) => Promise<string | null> }) {
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const byId = new Map(elements.map((e) => [e.id, e]));
  // A contractor can't overwrite a confirmed card.
  const locked = (id: string) => role === "Contractor" && byId.get(id)?.scope?.status === "Confirmed";
  const typedIds = typed.toUpperCase().split(/[\s,;]+/).filter(Boolean);
  const unknown = typedIds.filter((id) => !byId.has(id));
  const targets = [...new Set([...picked, ...typedIds.filter((id) => byId.has(id) && id !== element.id && !locked(id))])];
  const confirmsToo = role === "Consultant" && element.scope?.status === "Confirmed";

  async function show() {
    setOpen(true);
    setMessage("");
    try {
      const res = await fetch(`/api/scope/similar?elementId=${encodeURIComponent(element.id)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Couldn't load similar elements.");
      setGroups(data.groups);
    } catch (e) {
      setGroups([]);
      setMessage((e as Error).message);
    }
  }
  const toggle = (ids: string[], on: boolean) => setPicked((p) => {
    const next = new Set(p);
    for (const id of ids) if (!locked(id)) { if (on) next.add(id); else next.delete(id); }
    return next;
  });
  async function copy() {
    setBusy(true);
    setMessage("");
    const error = await send({ op: "copyScope", from: element.id, to: targets });
    setBusy(false);
    if (error) return setMessage(error);
    setMessage(`Copied to ${targets.length} element${targets.length === 1 ? "" : "s"}${confirmsToo ? " and confirmed" : role === "Contractor" ? ". The consultant has been asked to confirm" : ". Confirm the copies when they're right"}.`);
    setPicked(new Set());
    setTyped("");
    setOpen(false);
  }
  const state = (id: string) => {
    const s = byId.get(id)?.scope;
    return !s ? "no scope" : s.status === "Confirmed" ? "confirmed" : "draft";
  };

  if (!open) return <div className="scope-actions">
    <button className="secondary" onClick={show}>Copy to similar elements…</button>
    {message && <p className="hint" role="status">{message}</p>}
  </div>;

  return <div className="copy-scope">
    <h4>Copy this scope to similar elements</h4>
    {!groups && <p className="hint">Looking for similar elements…</p>}
    {groups?.length === 0 && !message && <p className="hint">Nothing found by detail, sheet, area or type. Link the detail to the other elements, place them on the same area, or type their numbers below.</p>}
    {groups?.map((g) => {
      const free = g.ids.filter((id) => !locked(id));
      const all = free.length > 0 && free.every((id) => picked.has(id));
      return <fieldset key={g.key} className="copy-group">
        <legend><label><input type="checkbox" checked={all} disabled={!free.length} onChange={(e) => toggle(g.ids, e.target.checked)} /> {g.label} ({g.ids.length})</label></legend>
        <div className="copy-ids">{g.ids.map((id) => <label key={id} className={locked(id) ? "locked" : ""} title={locked(id) ? "Confirmed — only the consultant can change it" : undefined}>
          <input type="checkbox" checked={picked.has(id)} disabled={locked(id)} onChange={(e) => toggle([id], e.target.checked)} /> {id} <span className="hint">{state(id)}</span>
        </label>)}</div>
      </fieldset>;
    })}
    <label className="field-label" htmlFor="copy-typed">Or type element numbers</label>
    <input id="copy-typed" value={typed} maxLength={4000} onChange={(e) => setTyped(e.target.value)} placeholder="e.g. E04 E05 E06" autoComplete="off" />
    {unknown.length > 0 && <p className="hint">Not in the project: {unknown.slice(0, 10).join(", ")}{unknown.length > 10 ? "…" : ""}</p>}
    <p className="hint">{confirmsToo ? "The copies will be confirmed, because this card is confirmed." : "The copies are drafts until the consultant confirms them."} A copy replaces any draft already on those elements{role === "Consultant" ? ", including confirmed cards" : ""}.</p>
    <div className="scope-actions">
      <button className="primary" disabled={busy || !targets.length || targets.length > 500} onClick={copy}>{busy ? "Copying…" : `Copy to ${targets.length} element${targets.length === 1 ? "" : "s"}`}</button>
      <button className="secondary" onClick={() => { setOpen(false); setPicked(new Set()); setTyped(""); setMessage(""); }}>Cancel</button>
    </div>
    {message && <p className="hint" role="status">{message}</p>}
  </div>;
}
