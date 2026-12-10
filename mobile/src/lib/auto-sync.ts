import { AppState, type AppStateStatus } from "react-native";
import { useSyncExternalStore } from "react";
import { onLocalChange, pendingCount } from "./db";
import { loadSettings, refreshElements, SignedOutError, signOutPhone, syncAll } from "./sync";

// Sends records without anyone pressing a button:
// - a moment after a scan, measurement, scale check or defect is saved
// - when the app comes back to the front
// - every so often while records are still waiting (no signal), sooner at first
// It pauses while the app is in the background. Everything is kept on the phone until sent,
// so nothing is lost without signal.

export type SyncState =
  | { kind: "not-connected"; pending: number }
  | { kind: "synced"; pending: 0; at: string | null }
  | { kind: "syncing"; pending: number; message: string }
  | { kind: "waiting"; pending: number; reason: "offline" | "problem"; problems: string[]; retryAt: number };

const retryDelays = [15_000, 30_000, 60_000, 120_000, 300_000];
const afterSaveDelay = 1_500;

let state: SyncState = { kind: "synced", pending: 0, at: null };
const listeners = new Set<() => void>();
const finishedListeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let running = false;
let again = false;
let failures = 0;
let active = AppState.currentState === "active";

function set(next: SyncState) {
  state = next;
  for (const l of listeners) l();
}

function schedule(ms: number) {
  if (timer) clearTimeout(timer);
  timer = active ? setTimeout(() => void run(), ms) : null;
}

async function run() {
  timer = null;
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    if (!(await loadSettings())) {
      set({ kind: "not-connected", pending: pendingCount() });
      return;
    }
    const pending = pendingCount();
    if (pending === 0) {
      failures = 0;
      await refreshElements();
      set({ kind: "synced", pending: 0, at: state.kind === "synced" ? state.at : null });
      return;
    }
    set({ kind: "syncing", pending, message: "Sending…" });
    const report = await syncAll((message) => set({ kind: "syncing", pending: pendingCount(), message }));
    const left = pendingCount();
    if (left === 0) {
      failures = 0;
      set({ kind: "synced", pending: 0, at: new Date().toISOString() });
      for (const l of finishedListeners) l();
      return;
    }
    const delay = retryDelays[Math.min(failures, retryDelays.length - 1)];
    failures++;
    set({ kind: "waiting", pending: left, reason: report.offline ? "offline" : "problem", problems: report.errors, retryAt: Date.now() + delay });
    schedule(delay);
  } catch (e) {
    if (e instanceof SignedOutError) {
      // Retrying can't help: the phone needs to sign in again. Its records stay saved.
      await signOutPhone();
      failures = 0;
      set({ kind: "not-connected", pending: pendingCount() });
      return;
    }
    const delay = retryDelays[Math.min(failures, retryDelays.length - 1)];
    failures++;
    set({ kind: "waiting", pending: pendingCount(), reason: "problem", problems: [e instanceof Error ? e.message : String(e)], retryAt: Date.now() + delay });
    schedule(delay);
  } finally {
    running = false;
    if (again) {
      again = false;
      schedule(0);
    }
  }
}

// Ask for a sync now (or shortly). Safe to call any number of times.
export function requestSync(delayMs = 0) {
  failures = 0;
  schedule(delayMs);
}

// Call once when the app starts. Returns a function that stops it.
export function startAutoSync(): () => void {
  const stopChanges = onLocalChange(() => requestSync(afterSaveDelay));
  const sub = AppState.addEventListener("change", (s: AppStateStatus) => {
    active = s === "active";
    if (active) requestSync();
    else if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  });
  requestSync();
  return () => {
    stopChanges();
    sub.remove();
    if (timer) clearTimeout(timer);
  };
}

// Runs after a sync that sent everything, e.g. to reload a list.
export function onSyncFinished(listener: () => void): () => void {
  finishedListeners.add(listener);
  return () => finishedListeners.delete(listener);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSyncState(): SyncState {
  return useSyncExternalStore(subscribe, () => state);
}

// One short line for the screen, e.g. "All synced" or "3 waiting for signal".
export function describeSync(s: SyncState): string {
  const n = (k: number) => `${k} record${k === 1 ? "" : "s"}`;
  switch (s.kind) {
    case "not-connected":
      return s.pending ? `${n(s.pending)} saved on this phone · sign in to send` : "Not signed in · tap to sign in";
    case "synced":
      return "All synced";
    case "syncing":
      return `Syncing ${n(s.pending)}…`;
    case "waiting":
      return s.reason === "offline" ? `${n(s.pending)} waiting for signal · saved on this phone` : `${n(s.pending)} not sent yet · will retry`;
  }
}
