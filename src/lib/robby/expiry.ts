const TZ = "America/New_York";

export interface EtParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: string;
}

/** Wall-clock parts in America/New_York. Hour 24 from some engines is treated as 00. */
export function etParts(date: Date): EtParts {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    hourCycle: "h23",
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const bag: Record<string, string> = {};
  for (const part of fmt.formatToParts(date)) bag[part.type] = part.value;
  let hour = Number(bag.hour);
  if (hour === 24) hour = 0;
  return {
    year: Number(bag.year),
    month: Number(bag.month),
    day: Number(bag.day),
    hour,
    minute: Number(bag.minute),
    weekday: bag.weekday ?? "",
  };
}

export function etDateString(date: Date): string {
  const p = etParts(date);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** UTC instant for a New York wall time. Corrects once so DST is taken from the resulting instant. */
export function etWallToUtc(year: number, month: number, day: number, hour: number, minute: number): Date {
  const guess = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
  const corrected = new Date(guess.getTime() - tzOffsetMs(guess));
  return new Date(guess.getTime() - tzOffsetMs(corrected));
}

function tzOffsetMs(instant: Date): number {
  const p = etParts(instant);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, 0);
  return asUtc - instant.getTime();
}

function isWeekday(weekday: string): boolean {
  return weekday !== "Sat" && weekday !== "Sun";
}

/**
 * 16:00 America/New_York on the current weekday if that close is still ahead,
 * otherwise 16:00 on the next weekday. Exchange holidays are not modeled.
 */
export function tradingDayClose(now: Date): Date {
  const p = etParts(now);
  const beforeClose = p.hour < 16;
  if (isWeekday(p.weekday) && beforeClose) return etWallToUtc(p.year, p.month, p.day, 16, 0);

  let cursor = etWallToUtc(p.year, p.month, p.day, 12, 0);
  for (let i = 0; i < 7; i++) {
    cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000);
    const next = etParts(cursor);
    if (isWeekday(next.weekday)) return etWallToUtc(next.year, next.month, next.day, 16, 0);
  }
  return etWallToUtc(p.year, p.month, p.day, 16, 0);
}
