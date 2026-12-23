import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Sparkline: a tiny inline trend line (Tremor/Recharts vocabulary,
 * reimplemented as plain SVG). Recharts was evaluated and not
 * adopted — a charting library for a 12-point line is bundle weight
 * Knowly's old-laptop budget cannot justify; this is ~40 lines, no
 * dependency, Chromium 109-safe, and still under Potato Mode (it
 * never animates).
 *
 * Honest by construction: it draws only the values it is given, the
 * caller supplies the aria-label describing the real series, and
 * fewer than two points renders nothing rather than inventing a
 * trend.
 */
export function Sparkline({
  values,
  label,
  width = 120,
  height = 32,
  className,
}: {
  values: readonly number[];
  /** Describes the real series, e.g. "Session accuracy, last 8 sessions". */
  label: string;
  width?: number;
  height?: number;
  className?: string;
}) {
  const points = values.filter((v) => Number.isFinite(v));
  if (points.length < 2) return null;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const pad = 3;
  const coords = points.map((v, i) => {
    const x = pad + (i / (points.length - 1)) * (width - pad * 2);
    const y = height - pad - ((v - min) / span) * (height - pad * 2);
    return [x, y] as const;
  });
  const line = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `${pad},${height - pad} ${line} ${width - pad},${height - pad}`;
  const [lastX, lastY] = coords[coords.length - 1]!;
  return (
    <svg
      data-slot="sparkline"
      role="img"
      aria-label={label}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      className={cn("shrink-0 text-primary", className)}
    >
      <polygon points={area} fill="currentColor" opacity={0.12} />
      <polyline
        points={line}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={lastX} cy={lastY} r={2.5} fill="currentColor" />
    </svg>
  );
}
