"use client";

import { useEffect, useState } from "react";

type State = { keySet: boolean; model: string; settings: { enabled: boolean; monthlyCapUsd: number; enabledBy?: string; enabledRole?: string }; spentUsd: number };

// The project's AI switch: off until someone turns it on (with the client's agreement, since
// documents are sent to the AI provider), and a monthly budget it can't go past.
export default function AiSettings() {
  const [state, setState] = useState<State | null>(null);
  const [cap, setCap] = useState("50");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    fetch("/api/ai/settings", { cache: "no-store" }).then((r) => r.json()).then((s: State) => {
      if (!active || !s.settings) return;
      setState(s);
      setCap(String(s.settings.monthlyCapUsd));
    }).catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  if (!state) return null;

  async function save(enabled: boolean) {
    if (enabled && !window.confirm("Turning AI on sends the text of linked drawings and specs to the AI provider (Anthropic) when someone drafts or checks a scope. Do you have the client's agreement?")) return;
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/ai/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled, monthlyCapUsd: Number(cap) }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? "Not saved.");
      setState({ ...state!, settings: body.settings });
      setMessage(enabled ? "AI is on for this project." : "AI is off. Nothing is sent to the AI provider.");
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const s = state.settings;
  return <section className="docs-card" style={{ display: "block" }}>
    <strong>AI scope help</strong> <span className="docs-tag">{s.enabled ? "On" : "Off"}</span>
    <p className="muted" style={{ fontSize: 14, margin: "6px 0 10px" }}>
      Drafts each element&apos;s scope card from its linked sheets and specs, and checks work against the confirmed card. When on, the text of those documents is sent to the AI provider (Anthropic).
      {!state.keySet && " Not set up on this site yet: ANTHROPIC_API_KEY is missing in Vercel."}
    </p>
    <div className="map-row" style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "end" }}>
      <label style={{ display: "flex", flexDirection: "column", gap: 6, fontWeight: 600, fontSize: 14 }}>Monthly budget (US$)
        <input type="number" min={0} max={10000} value={cap} onChange={(e) => setCap(e.target.value)} style={{ width: 120 }} />
      </label>
      <button className="docs-primary" style={{ padding: "0 18px" }} disabled={busy} onClick={() => void save(!s.enabled)}>{s.enabled ? "Turn AI off" : "Turn AI on"}</button>
      {s.enabled && <button className="docs-primary" style={{ padding: "0 18px", background: "#fff", color: "#1c1c1e", border: "1px solid #d4d4d8" }} disabled={busy} onClick={() => void save(true)}>Save budget</button>}
    </div>
    <p className="muted" style={{ fontSize: 14, marginTop: 8 }}>Spent this month: US${state.spentUsd.toFixed(2)} of ${s.monthlyCapUsd}{s.enabledBy ? ` · last set by ${s.enabledBy} (${s.enabledRole})` : ""}</p>
    {message && <p role="status" style={{ fontWeight: 600 }}>{message}</p>}
  </section>;
}
