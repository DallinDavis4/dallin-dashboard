const KEY = "mission-control.news-leads-open";

let cached: boolean | null = null;
const listeners = new Set<() => void>();

function readStored(): boolean {
  try {
    return localStorage.getItem(KEY) !== "0";
  } catch {
    return true;
  }
}

/** Open unless this device collapsed it before. */
export function getNewsLeadsOpen(): boolean {
  if (typeof window === "undefined") return true;
  if (cached == null) cached = readStored();
  return cached;
}

export function getNewsLeadsOpenServer(): boolean {
  return true;
}

export function setNewsLeadsOpen(open: boolean): void {
  cached = open;
  try {
    localStorage.setItem(KEY, open ? "1" : "0");
  } catch {
    /* private mode can refuse storage; the toggle still works for this visit */
  }
  for (const listener of listeners) listener();
}

export function subscribeNewsLeadsOpen(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
