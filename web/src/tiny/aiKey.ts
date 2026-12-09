import { useEffect, useState } from "react";

/**
 * The visitor's own provider key for AI readings.
 *
 * It is kept in this browser only. It leaves the browser only inside the one request the
 * person makes by pressing the AI button, and the server uses it for that request without
 * storing or logging it. It is never put in a link, a note or a saved check.
 */
export const AI_KEY_STORE = "tiny.aiKey";
const CHANGED = "tiny:ai-key";
// Google AI Studio keys may carry a dot (newer keys look like "AQ." followed by the rest).
const SHAPE = /^[A-Za-z0-9._-]{20,200}$/;

/** True when the text has the shape of a provider key (letters, digits, dot, dash, underscore; 20 to 200 long). */
export function looksLikeKey(text: string): boolean {
  return SHAPE.test(text.trim());
}

export function readAiKey(): string | null {
  try {
    const stored = localStorage.getItem(AI_KEY_STORE);
    return stored && looksLikeKey(stored) ? stored : null;
  } catch {
    return null;
  }
}

/** Keep the key in this browser, or remove it when given null. Returns false when storage refuses. */
export function saveAiKey(key: string | null): boolean {
  try {
    if (key === null) localStorage.removeItem(AI_KEY_STORE);
    else if (looksLikeKey(key)) localStorage.setItem(AI_KEY_STORE, key.trim());
    else return false;
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(CHANGED));
  return true;
}

/** Only the last four characters, for showing which key is kept without showing the key. */
export function maskedKey(key: string): string {
  return `ลงท้ายด้วย ${key.slice(-4)}`;
}

/** The kept key, updated when it is saved or removed anywhere on the page or in another tab. */
export function useAiKey(): string | null {
  const [key, setKey] = useState<string | null>(readAiKey);
  useEffect(() => {
    const read = () => setKey(readAiKey());
    window.addEventListener(CHANGED, read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener(CHANGED, read);
      window.removeEventListener("storage", read);
    };
  }, []);
  return key;
}
