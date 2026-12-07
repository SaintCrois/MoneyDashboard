import { useCallback, useEffect, useRef, useState } from "react";

/** Sent on the window when a stored value is written, so other readers of the same key follow. */
const STORED_CHANGED = "whymove:stored";
let nextReader = 1;

/**
 * State mirrored to localStorage, so holdings and settings survive a reload.
 * Every component that reads a key sees a write to it, from this tab or another one. The chat
 * stays alive while other pages are open, so it must not keep an old copy of what they change.
 */
export function useStored<T>(key: string, initial: T): [T, (v: T) => void] {
  const fallback = useRef(initial);
  const reader = useRef(0);
  if (!reader.current) reader.current = nextReader++;
  const read = useCallback((): T => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback.current;
    } catch {
      return fallback.current;
    }
  }, [key]);
  const [value, setValue] = useState<T>(read);
  useEffect(() => {
    const onWrite = (event: Event) => {
      if (event instanceof StorageEvent) {
        if (event.key === key || event.key === null) setValue(read());
        return;
      }
      const { key: written, by } = (event as CustomEvent<{ key: string; by: number }>).detail;
      if (written === key && by !== reader.current) setValue(read());
    };
    window.addEventListener(STORED_CHANGED, onWrite);
    window.addEventListener("storage", onWrite);
    return () => {
      window.removeEventListener(STORED_CHANGED, onWrite);
      window.removeEventListener("storage", onWrite);
    };
  }, [key, read]);
  const set = useCallback(
    (v: T) => {
      setValue(v);
      try {
        localStorage.setItem(key, JSON.stringify(v));
      } catch {
        /* storage unavailable: keep in memory only */
        return;
      }
      window.dispatchEvent(new CustomEvent(STORED_CHANGED, { detail: { key, by: reader.current } }));
    },
    [key],
  );
  return [value, set];
}

export type Load<T> = { status: "loading" } | { status: "error" } | { status: "ready"; data: T };

/** Fetch on mount and whenever deps change. `reload` refetches without clearing the screen. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]): [Load<T>, () => void] {
  const [state, setState] = useState<Load<T>>({ status: "loading" });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    if (tick === 0) setState({ status: "loading" });
    fn()
      .then((data) => alive && setState({ status: "ready", data }))
      .catch(() => alive && setState({ status: "error" }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return [state, () => setTick((t) => t + 1)];
}

/** Hash route: "#/stock/PTT" -> ["stock", "PTT"]. */
export function useRoute(): string[] {
  const read = () => window.location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const [parts, setParts] = useState<string[]>(read);
  useEffect(() => {
    const on = () => setParts(read());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return parts;
}
