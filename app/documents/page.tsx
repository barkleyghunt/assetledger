"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { DocumentKind, ProjectDocument } from "@/lib/documents";
import AiSettings from "./ai-settings";
import "./documents.css";

type Doc = ProjectDocument & { current: boolean; replacedBy: string | null };
const kindNames: Record<DocumentKind, string> = { drawing: "Drawings", specification: "Specifications", report: "Reports", other: "Other" };
const when = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "short", day: "numeric" });
const mb = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

// Sends a file straight to storage with a signed link, reporting progress (big drawing sets can take a while).
function put(url: string, file: File, onProgress: (p: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (${xhr.status}).`)));
    xhr.onerror = () => reject(new Error("Upload blocked. File storage may need to allow uploads from this site (see README: CORS)."));
    xhr.send(file);
  });
}

// The project's drawings, specifications and reports. Each upload is kept; a new revision of
// the same sheet or section becomes current and the older one is shown as superseded.
export default function DocumentsPage() {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [message, setMessage] = useState("");
  const [kind, setKind] = useState<DocumentKind>("drawing");
  const [title, setTitle] = useState("");
  const [reference, setReference] = useState("");
  const [revision, setRevision] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [showOld, setShowOld] = useState(false);
  // Set when uploading a new revision of an existing document.
  const [replacing, setReplacing] = useState<Doc | null>(null);
  // Drawings and specifications are issued by the consultant only.
  const [me, setMe] = useState<"Contractor" | "Consultant" | null>(null);
  const issues = (k: DocumentKind) => me === "Consultant" || (k !== "drawing" && k !== "specification");

  const load = useCallback(async () => {
    const res = await fetch("/api/documents", { cache: "no-store" }).catch(() => null);
    const body = await res?.json().catch(() => ({}));
    if (res?.ok) setDocs(body.documents);
    else setMessage(body?.error ?? "Could not load documents.");
  }, []);
  useEffect(() => {
    let active = true;
    fetch("/api/documents", { cache: "no-store" })
      .then(async (res) => ({ ok: res.ok, body: await res.json().catch(() => ({})) }))
      .then(({ ok, body }) => {
        if (!active) return;
        if (!ok) return setMessage(body.error ?? "Could not load documents.");
        setDocs(body.documents);
        setMe(body.me ?? null);
        if (body.me === "Contractor") setKind("report");
      })
      .catch(() => active && setMessage("Could not reach the server."));
    return () => {
      active = false;
    };
  }, []);

  async function upload() {
    if (!file) return;
    setMessage("");
    setProgress(0);
    try {
      const start = await fetch("/api/documents/upload", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fileName: file.name }) });
      const s = await start.json().catch(() => ({}));
      if (!start.ok) throw new Error(s.error ?? "Could not start the upload.");
      await put(s.url, file, setProgress);
      const done = await fetch("/api/documents", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: s.id, fileName: file.name, kind, title, reference, revision, replaces: replacing?.id ?? null }) });
      const d = await done.json().catch(() => ({}));
      if (!done.ok) throw new Error(d.error ?? "Could not register the document.");
      setMessage(replacing ? `${title} uploaded as the new revision. Areas and element links still on the old one are flagged: switch them on the Project map and on each element.` : `${title} uploaded.`);
      setReplacing(null);
      setTitle("");
      setReference("");
      setRevision("");
      setFile(null);
      await load();
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setProgress(null);
    }
  }

  const shown = docs.filter((d) => showOld || d.current);
  const superseded = docs.filter((d) => !d.current).length;

  return <main className="docs">
    <Link href="/workflow" style={{ color: "#1c1c1e", fontWeight: 600 }}>← Workflow</Link>
    <h1>Drawings and specifications</h1>
    <p className="muted">{me === "Contractor" ? "The consultant issues the drawings and specifications. You can read and link them, and upload reports and other files (submittals, test results, photos)." : "Upload the project set. Link each element to its sheets and spec sections from the element page."}</p>

    {replacing && <p className="docs-replacing" role="status">Uploading a new revision of <strong>{replacing.reference ? `${replacing.reference} · ` : ""}{replacing.title}{replacing.revision ? ` (rev ${replacing.revision})` : ""}</strong>. The old one stays on record, marked superseded. <button type="button" className="text-button" onClick={() => setReplacing(null)}>Cancel</button></p>}
    <form className="docs-card" onSubmit={(e) => { e.preventDefault(); void upload(); }}>
      <label>Type
        <select value={kind} onChange={(e) => setKind(e.target.value as DocumentKind)}>
          {(Object.keys(kindNames) as DocumentKind[]).filter(issues).map((k) => <option key={k} value={k}>{kindNames[k].replace(/s$/, "")}</option>)}
        </select>
      </label>
      <label>Sheet or section number
        <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={60} placeholder={kind === "specification" ? "04 43 00" : "A-301"} />
      </label>
      <label>Title
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder={kind === "specification" ? "Stone masonry restoration" : "South elevation"} required />
      </label>
      <label>Revision
        <input value={revision} onChange={(e) => setRevision(e.target.value)} maxLength={20} placeholder="e.g. 3 or IFC" />
      </label>
      <label className="wide">File (PDF, JPG, PNG, Word or Excel, up to 200 MB)
        <input type="file" accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      {progress != null && <div className="docs-progress wide" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${progress * 100}%` }} /></div>}
      <button className="docs-primary wide" type="submit" disabled={progress != null || !file || !title.trim()}>{progress != null ? `Uploading… ${Math.round(progress * 100)}%` : "Upload"}</button>
    </form>

    {message && <p role="status" style={{ marginTop: 16, fontWeight: 600 }}>{message}</p>}
    <AiSettings />

    {superseded > 0 && <p style={{ marginTop: 24 }}><label><input type="checkbox" checked={showOld} onChange={(e) => setShowOld(e.target.checked)} style={{ minHeight: 0 }} /> Show superseded revisions ({superseded})</label></p>}
    {(Object.keys(kindNames) as DocumentKind[]).map((k) => {
      const list = shown.filter((d) => d.kind === k).sort((a, b) => a.reference.localeCompare(b.reference, undefined, { numeric: true }) || b.uploadedAt.localeCompare(a.uploadedAt));
      if (!list.length) return null;
      return <section key={k}>
        <h2>{kindNames[k]}</h2>
        {list.map((d) => <div key={d.id} className="docs-row">
          <div>
            <a className={d.current ? "" : "old"} href={`/api/documents/file?id=${d.id}`} target="_blank" rel="noreferrer">{d.reference ? `${d.reference} · ` : ""}{d.title}</a>
            {d.revision && <span className="docs-tag">Rev {d.revision}</span>}
            {!d.current && <span className="docs-tag">Superseded</span>}
            {d.current && issues(d.kind) && <button type="button" className="text-button" style={{ marginLeft: 8 }} onClick={() => { setReplacing(d); setKind(d.kind); setReference(d.reference); setTitle(d.title); setRevision(""); setFile(null); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Upload new revision</button>}
            <div className="muted" style={{ fontSize: 14 }}>{when(d.uploadedAt)} · {d.uploadedBy} ({d.role}) · {mb(d.sizeBytes)}</div>
          </div>
        </div>)}
      </section>;
    })}
    {docs.length === 0 && !message && <p className="muted" style={{ marginTop: 24 }}>No documents yet.</p>}
  </main>;
}
