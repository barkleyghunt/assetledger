"use client";

import Link from "next/link";
import QRCode from "qrcode";
import { useCallback, useEffect, useState } from "react";

type Phone = { id: string; label: string; connectedAt: string; disconnectedAt: string | null };
type Pairing = { id: string; qr: string; server: string; expiresAt: string };

const when = (iso: string) => new Date(iso).toLocaleString("en-CA", { timeZone: "America/Toronto", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

async function fetchPhones(): Promise<{ phones: Phone[] } | { error: string }> {
  try {
    const res = await fetch("/api/phones", { cache: "no-store" });
    const body = await res.json().catch(() => ({}));
    return res.ok ? { phones: body.phones } : { error: body.error ?? "Could not load your phones." };
  } catch {
    return { error: "Could not reach the server." };
  }
}

// Connect a phone by scanning a QR code. The code works once, for 10 minutes.
export default function PhonesPage() {
  const [phones, setPhones] = useState<Phone[]>([]);
  const [label, setLabel] = useState("My phone");
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const apply = useCallback((r: { phones: Phone[] } | { error: string }) => {
    if ("phones" in r) setPhones(r.phones);
    else setMessage(r.error);
    return "phones" in r ? r.phones : null;
  }, []);
  const load = useCallback(async () => apply(await fetchPhones()), [apply]);

  useEffect(() => {
    let live = true;
    fetchPhones().then((r) => { if (live) apply(r); });
    return () => { live = false; };
  }, [apply]);

  // While a code is showing, ask the server every few seconds whether this code has been used.
  useEffect(() => {
    if (!pairing) return;
    const timer = setInterval(async () => {
      const res = await fetch(`/api/phones?pairing=${pairing.id}`, { cache: "no-store" }).catch(() => null);
      const state = (await res?.json().catch(() => null)) as { used?: boolean; expired?: boolean } | null;
      if (state?.used) {
        setPairing(null);
        setMessage("Phone connected.");
        load();
      } else if (state?.expired) {
        setPairing(null);
        setMessage("That code expired. Make a new one when your phone is ready.");
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [pairing, load]);

  // Cancel stops the code working straight away, not just hides it.
  async function cancel() {
    if (!pairing) return;
    const id = pairing.id;
    setPairing(null);
    await fetch("/api/phones", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ pairing: id }) }).catch(() => null);
    setMessage("Code cancelled.");
  }

  async function makeCode() {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/phones", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return setMessage(body.error ?? "Could not make a code.");
      setPairing({ id: body.pairing, qr: await QRCode.toDataURL(body.link, { margin: 1, width: 280 }), server: body.server, expiresAt: body.expiresAt });
    } finally {
      setBusy(false);
    }
  }

  async function disconnect(p: Phone) {
    if (!window.confirm(`Disconnect ${p.label}? It will stop syncing straight away.`)) return;
    const res = await fetch("/api/phones", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: p.id }) });
    const body = await res.json().catch(() => ({}));
    setMessage(res.ok ? `${p.label} disconnected.` : body.error ?? "Could not disconnect.");
    load();
  }

  const active = phones.filter((p) => !p.disconnectedAt);
  const insecure = pairing && !pairing.server.startsWith("https://");

  return <main style={{ maxWidth: 560, margin: "0 auto", padding: "56px 20px", fontFamily: "Inter, system-ui, sans-serif", color: "#1c1c1e" }}>
    <Link href="/workflow" style={{ color: "#1c1c1e", fontWeight: 600 }}>← Workflow</Link>
    <h1 style={{ fontSize: 30, margin: "20px 0 6px" }}>Your phones</h1>
    <p style={{ margin: 0, color: "#5b5b60" }}>Connect the Asset Ledger app to send scans, photos and defects.</p>

    <section style={{ marginTop: 28, padding: 20, border: "1px solid #e4e4e7", borderRadius: 16 }}>
      {pairing ? <div style={{ textAlign: "center" }}>
        {/* A generated data: image; next/image adds nothing here. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={pairing.qr} alt="QR code to connect your phone" width={280} height={280} />
        <p style={{ fontWeight: 600, margin: "12px 0 4px" }}>Scan with your phone&apos;s camera</p>
        <p style={{ margin: 0, color: "#5b5b60" }}>Or in the app: Settings › Scan QR code. Works once, until {when(pairing.expiresAt)}.</p>
        {insecure && <p style={{ color: "#9a4a00" }}>This is a local address, which a phone can&apos;t reach. Open this page on the live site to connect a phone.</p>}
        <button onClick={cancel} style={{ marginTop: 14, minHeight: 44, padding: "0 18px", borderRadius: 12, border: "1px solid #1c1c1e", background: "#fff", font: "inherit", fontWeight: 600 }}>Cancel</button>
      </div> : <form onSubmit={(e) => { e.preventDefault(); makeCode(); }} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <label htmlFor="phone-label" style={{ fontWeight: 600 }}>Phone name</label>
        <input id="phone-label" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} style={{ minHeight: 44, padding: "0 14px", border: "1px solid #d4d4d8", borderRadius: 12, font: "inherit" }} />
        <button type="submit" disabled={busy || !label.trim()} style={{ minHeight: 52, borderRadius: 12, border: 0, background: "#1d4ed8", color: "#fff", font: "inherit", fontSize: 16, fontWeight: 600 }}>{busy ? "Making code…" : "Connect a phone"}</button>
      </form>}
    </section>

    {message && <p role="status" style={{ marginTop: 16, fontWeight: 600 }}>{message}</p>}

    <h2 style={{ fontSize: 18, marginTop: 32 }}>Connected</h2>
    {active.length === 0 ? <p style={{ color: "#5b5b60" }}>No phones connected yet.</p> : active.map((p) => <div key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 0", borderTop: "1px solid #ececec" }}>
      <div><strong>{p.label}</strong><div style={{ color: "#5b5b60", fontSize: 14 }}>Since {when(p.connectedAt)}</div></div>
      <button onClick={() => disconnect(p)} style={{ minHeight: 44, padding: "0 14px", borderRadius: 12, border: "1px solid #d4d4d8", background: "#fff", font: "inherit" }}>Disconnect</button>
    </div>)}
  </main>;
}
