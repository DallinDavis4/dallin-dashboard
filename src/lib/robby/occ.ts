/** Parsed OCC symbol, for example CSCO270416C00110000. Strike is the 8-digit field divided by 1000. */
export interface OccContract {
  underlying: string;
  expiration: string;
  kind: "C" | "P";
  strike: number;
}

const OCC = /^([A-Z]{1,6})(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/;

export function parseOcc(symbol: string): OccContract | null {
  const match = OCC.exec(symbol.trim().toUpperCase());
  if (!match) return null;
  const year = 2000 + Number(match[2]);
  const month = Number(match[3]);
  const day = Number(match[4]);
  const expiration = `${year}-${match[3]}-${match[4]}`;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) return null;
  const strike = Number(match[6]) / 1000;
  if (strike <= 0) return null;
  return { underlying: match[1], expiration, kind: match[5] as "C" | "P", strike };
}

export function occMatches(input: {
  symbol: string;
  underlying: string;
  expiration: string;
  strike: number;
  structure: "long_call" | "long_put";
}): boolean {
  const parsed = parseOcc(input.symbol);
  if (!parsed) return false;
  const kind = input.structure === "long_call" ? "C" : "P";
  return (
    parsed.underlying === input.underlying.toUpperCase() &&
    parsed.expiration === input.expiration &&
    parsed.kind === kind &&
    Math.round(parsed.strike * 1000) === Math.round(input.strike * 1000)
  );
}
