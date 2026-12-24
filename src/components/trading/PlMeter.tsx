import { cn } from "@/lib/utils";

/** Compact P/L meter. Spreads run from max loss (0) to max profit (1). */
export function PlMeter({
  value,
  tone,
  label,
}: {
  value: number;
  tone: "up" | "down" | "flat";
  label: string;
}) {
  const width = `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`;
  return (
    <div className="pl-meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(1, Math.max(0, value)) * 100)}>
      <span
        className={cn(tone === "down" ? "bg-red/80" : tone === "up" ? "bg-green/80" : "bg-ink-faint")}
        style={{ width }}
      />
    </div>
  );
}
