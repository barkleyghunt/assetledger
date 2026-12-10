"use client";

import { useEffect, useRef, useState } from "react";
import { noticeType, type Notice, type NoticeType, type Role } from "./workflow-model";

// Colour and word for each kind of message (the word is there too, so colour is never the only cue).
export const noticeLabels: Record<NoticeType, string> = { stop: "Full-Stop", question: "Question", approved: "Approved", progress: "Progress", comment: "Comment", plan: "Plan" };

export default function LedgerInbox({ notices, role, busy, open, markRead }: {
  notices: Notice[]; role: Role; busy: boolean; open: (id: string) => void; markRead: (ids: number[]) => void;
}) {
  const [filter, setFilter] = useState("Unread");
  const visible = notices.filter(n => filter === "All" || !n.read);
  const unread = notices.filter(n => !n.read).length;
  return <section className="panel" aria-label="Ledger Inbox">
    <div className="panel-heading"><h2>Ledger Inbox</h2><span className="count">{unread} unread</span></div>
    <p className="hint">{role} mailbox · shared with others in your project role. Reading a message does not complete the asset’s outstanding action.</p>
    <div className="flow-actions">{["Unread", "All"].map(value => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value}</button>)}<button disabled={busy || !unread} onClick={() => markRead(notices.filter(n => !n.read).map(n => n.id))}>Mark all read</button></div>
    {visible.length ? visible.map(n => <article className={`inbox-note note-${noticeType(n)} ${n.read ? "read" : ""}`} key={n.id}>
      <span className="eyebrow"><span className="note-type">{noticeLabels[noticeType(n)]}</span> · {n.read ? "READ" : "NEW"} · {new Date(n.at).toLocaleString("en-CA", { timeZone: "America/Toronto", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })} ET</span>
      <button className="text-button" onClick={() => open(n.element)}>{n.element || "Project controls"} →</button><p>{n.text}</p>
      {!n.read && <button className="text-button" disabled={busy} onClick={() => markRead([n.id])}>Mark read</button>}
    </article>) : <p className="empty">{filter === "Unread" ? "No unread messages. Outstanding actions remain in Your next actions." : "No messages for this role."}</p>}
  </section>;
}

export function InboxAlert({ notices, role }: { notices: Notice[]; role: Role }) {
  const [sound, setSound] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const seen = useRef<Set<number> | null>(null);
  const context = useRef<AudioContext | null>(null);
  useEffect(() => {
    const incoming = notices.filter(n => n.recipient === role);
    const added = seen.current ? incoming.filter(n => !n.read && !seen.current!.has(n.id)) : [];
    seen.current = new Set(incoming.map(n => n.id));
    if (!added.length) return;
    // Announce asynchronously to keep render pure and batch arrivals into one alert.
    const timer = window.setTimeout(() => setAnnouncement(`${added.length} new Ledger Inbox ${added.length === 1 ? "message" : "messages"}.`), 0);
    if (sound && context.current?.state === "running") {
      const audio = context.current; const tone = audio.createOscillator(); const gain = audio.createGain();
      tone.frequency.value = 660; gain.gain.setValueAtTime(0.06, audio.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.25);
      tone.connect(gain); gain.connect(audio.destination); tone.start(); tone.stop(audio.currentTime + 0.25);
    }
    return () => window.clearTimeout(timer);
  }, [notices, role, sound]);
  useEffect(() => () => { void context.current?.close(); }, []);
  return <div className="inbox-alert"><label><input type="checkbox" checked={sound} onChange={async event => {
    const enabled = event.target.checked;
    if (enabled) {
      try { context.current ??= new AudioContext(); await context.current.resume(); } catch { setAnnouncement("Sound is unavailable in this browser."); return; }
    }
    setSound(enabled);
  }} /> Sound for new inbox messages</label><span role="status" aria-live="polite">{announcement}</span><small>Checks on refresh or when you return to this tab. No alerts while the app is closed.</small></div>;
}
