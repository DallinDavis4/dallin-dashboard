const KEY = "mission-control.paper-ideas-open";

let cached: boolean | null = null;
const listeners = new Set<() => void>();

function readStored(): boolean {
  try {
    return localStorage.getItem(KEY) !== "0";
  } catch {
    return true;
  }
}

export function getPaperIdeasOpen(): boolean {
  if (typeof window === "undefined") return true;
  if (cached == null) cached = readStored();
  return cached;
}

export function getPaperIdeasOpenServer(): boolean {
  return true;
}

export function setPaperIdeasOpen(open: boolean): void {
  cached = open;
  try {
    localStorage.setItem(KEY, open ? "1" : "0");
  } catch {
    /* private mode can refuse storage; the toggle still works for this visit */
  }
  for (const listener of listeners) listener();
}

export function subscribePaperIdeasOpen(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
