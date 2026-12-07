"use client";

import { useEffect, useRef, type CSSProperties } from "react";

const key = "assetledger.email";

// An email field that fills in the last email used on this device, so it needn't be typed
// each time. Only the email is kept, in this browser; never the password.
export default function EmailInput({ style }: { style?: CSSProperties }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    try {
      const saved = localStorage.getItem(key);
      if (saved && !input.value) input.value = saved;
    } catch {
      // Storage can be off (private browsing); the field just starts empty.
    }
    const form = input.form;
    const remember = () => {
      try {
        if (input.value.trim()) localStorage.setItem(key, input.value.trim());
      } catch {}
    };
    form?.addEventListener("submit", remember);
    return () => form?.removeEventListener("submit", remember);
  }, []);
  return <input ref={ref} name="email" type="email" autoComplete="email" required maxLength={254} style={style} />;
}
