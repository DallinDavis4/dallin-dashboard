"use client";

import { Area, AreaChart, ResponsiveContainer, YAxis } from "recharts";
import type { MetricReading } from "@/lib/types";

export function Sparkline({ points, color = "#3CF2FF" }: { points: MetricReading[]; color?: string }) {
  if (points.length < 2) return null;
  const id = `spark-${points[0].metric}`;
  const data = points.map((p) => ({ v: p.value }));
  return (
    <div className="h-12 w-full" aria-hidden>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.35} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <YAxis hide domain={["dataMin", "dataMax"]} />
          <Area
            type="monotone"
            dataKey="v"
            stroke={color}
            strokeWidth={1.5}
            fill={`url(#${id})`}
            isAnimationActive={false}
            dot={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
