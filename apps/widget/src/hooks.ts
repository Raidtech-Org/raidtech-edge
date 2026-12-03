import { useEffect, useReducer, useState } from "preact/hooks";
import { hub } from "./hub.ts";

/** Re-renders when the hub connection status changes. */
export function useHubStatus() {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => hub.onStatus(() => bump(undefined)), []);
  return hub.status;
}

/** Latest payload of a hub event (undefined until the first one arrives). */
export function useHubEvent<T>(module: string, event: string): T | undefined {
  const [value, setValue] = useState<T>();
  useEffect(() => hub.on<T>(module, event, setValue), [module, event]);
  return value;
}

/** Ticks every `ms` milliseconds (clocks). */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** Tiny per-viewer persistence; localStorage can throw or be missing in some hosts. */
export function loadPref<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(`raidtech:${key}`);
    return v === null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}

export function savePref(key: string, value: unknown) {
  try {
    localStorage.setItem(`raidtech:${key}`, JSON.stringify(value));
  } catch {
    /* ignore */
  }
  for (const fn of prefListeners.get(key) ?? []) fn(value);
}

const prefListeners = new Map<string, Set<(v: unknown) => void>>();

/** A saved preference shared live by every component using the same key (e.g. compact mode). */
export function useSharedPref<T>(key: string, fallback: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => loadPref(key, fallback));
  useEffect(() => {
    let set = prefListeners.get(key);
    if (!set) prefListeners.set(key, (set = new Set()));
    const fn = (v: unknown) => setValue(v as T);
    set.add(fn);
    return () => void set.delete(fn);
  }, [key]);
  return [value, (v: T) => savePref(key, v)];
}

/** Discord module: icons-only keys in one narrow column (toggled next to the settings key). */
export const useCompact = () => useSharedPref("discord.compact", false);
