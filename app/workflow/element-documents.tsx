"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { ProjectDocument } from "@/lib/documents";

type Doc = ProjectDocument & { current: boolean; replacedBy: string | null };
type DocLink = { id: string; documentId: string; detail: string; addedBy: string; role: string };

// The sheets and spec sections that apply to this element, e.g. A-301 detail 5, 04 43 00 §3.4.
export default function ElementDocuments({ elementId }: { elementId: string }) {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [links, setLinks] = useState<DocLink[]>([]);
  const [pick, setPick] = useState("");
  const [detail, setDetail] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const fetchAll = useCallback(() => fetch(`/api/documents?element=${encodeURIComponent(elementId)}`, { cache: "no-store" })
    .then(async (res) => ({ ok: res.ok, body: await res.json().catch(() => ({})) })), [elementId]);
  const apply = useCallback(({ ok, body }: { ok: boolean; body: { documents?: Doc[]; links?: DocLink[]; error?: string } }) => {
    if (!ok) return setMessage(body.error ?? "Could not load documents.");
    setDocs(body.documents ?? []);
    setLinks(body.links ?? []);
  }, []);
  useEffect(() => {
    let active = true;
    fetchAll().then((r) => active && apply(r)).catch(() => active && setMessage("Could not reach the server."));
    return () => {
      active = false;
    };
  }, [fetchAll, apply]);

  async function change(init: RequestInit, url: string): Promise<boolean> {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(url, init);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage(body.error ?? "Could not save.");
        return false;
      }
      setPick("");
      setDetail("");
      apply(await fetchAll());
      return true;
    } finally {
      setBusy(false);
    }
  }

  const byId = new Map(docs.map((d) => [d.id, d]));
  const label = (d: Doc) => `${d.reference ? `${d.reference} · ` : ""}${d.title}${d.revision ? ` (rev ${d.revision})` : ""}`;
  const newer = (d: Doc) => (d.current ? null : docs.find((x) => x.id === d.replacedBy) ?? null);
  // Moves a link to the new revision: link the new one with the same detail, then remove the old link.
  const switchLink = (l: DocLink, to: Doc) => change({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ elementId, documentId: to.id, detail: l.detail }) }, "/api/documents/links").then((linked) => linked && change({ method: "DELETE" }, `/api/documents/links?id=${l.id}`));

  return <section className="element-docs">
    <h3>Drawings and specifications</h3>
    {links.length === 0 ? <p className="hint">None linked yet. Link the sheets and spec sections that apply to this element.</p> : <ul>
      {links.map((l) => {
        const d = byId.get(l.documentId);
        if (!d) return null;
        const n = newer(d);
        return <li key={l.id}>
          <a href={`/api/documents/file?id=${d.id}`} target="_blank" rel="noreferrer">{label(d)}</a>{l.detail && ` · ${l.detail}`}
          {n && <span className="docs-warning"> Superseded: newer revision <a href={`/api/documents/file?id=${n.id}`} target="_blank" rel="noreferrer">{n.revision ? `rev ${n.revision}` : "uploaded"}</a> <button className="text-button" disabled={busy} onClick={() => void switchLink(l, n)}>Switch</button></span>}
          <button className="text-button" disabled={busy} onClick={() => change({ method: "DELETE" }, `/api/documents/links?id=${l.id}`)} aria-label={`Remove link to ${label(d)}`}>Remove</button>
        </li>;
      })}
    </ul>}
    {docs.length === 0 ? <p className="hint">No documents uploaded yet. <Link href="/documents">Upload drawings and specs</Link>.</p> : <form className="element-docs-add" onSubmit={(e) => { e.preventDefault(); void change({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ elementId, documentId: pick, detail }) }, "/api/documents/links"); }}>
      <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Document">
        <option value="">Choose a sheet or section…</option>
        {docs.filter((d) => d.current).map((d) => <option key={d.id} value={d.id}>{label(d)}</option>)}
      </select>
      <input value={detail} onChange={(e) => setDetail(e.target.value)} maxLength={200} placeholder="Detail, e.g. detail 5 or §3.4" aria-label="Detail" />
      <button className="secondary" type="submit" disabled={busy || !pick}>Link</button>
    </form>}
    {message && <p className="hint" role="status">{message}</p>}
  </section>;
}
