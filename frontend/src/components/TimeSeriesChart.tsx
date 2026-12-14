// A reusable chart for any "value over time" data: response time, CPU %,
// memory %, network speed...
//
// The time axis is a real clock: points are placed by WHEN they happened,
// so if there was no data for 10 minutes, you see a 10-minute gap.
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatDateTime, formatTime } from "../format";

type Series = {
  key: string;   // which field of each data point to draw
  label: string; // name shown in the tooltip
  color: string;
};

type Props = {
  data: Record<string, unknown>[]; // any order
  timeKey: string;                 // field holding the ISO time, e.g. "checked_at"
  series: Series[];
  formatValue: (value: number) => string;
  windowMinutes?: number;          // how much time the x-axis covers, ending now...
  range?: [number, number];        // ...or a fixed time range (ms), e.g. around a past outage
  highlight?: { from: number; to: number; label: string }; // shaded band, e.g. the outage
  markers?: { at: number; label: string }[];                // vertical lines, e.g. status page updates
  yMax?: number;                   // e.g. 100 for percentages
  height?: number;
};

// If two points are further apart than this, assume data was missing in
// between and break the line instead of drawing a straight line across.
const GAP_FACTOR = 3;

export function TimeSeriesChart({
  data,
  timeKey,
  series,
  formatValue,
  windowMinutes = 60,
  range,
  highlight,
  markers = [],
  yMax,
  height = 220,
}: Props) {
  if (data.length < 2) {
    return (
      <div className="flex items-center justify-center text-sm text-slate-500" style={{ height }}>
        Not enough data yet. Check back in a minute.
      </div>
    );
  }

  // Convert times to numbers (milliseconds) and sort oldest -> newest.
  const points = data
    .map((d) => ({ ...d, t: new Date(String(d[timeKey])).getTime() }))
    .sort((a, b) => a.t - b.t);

  // Typical spacing between points, then insert an empty point into any
  // gap much bigger than that. An empty point = a break in the line.
  const gaps = points.slice(1).map((p, i) => p.t - points[i].t).sort((a, b) => a - b);
  const typicalGap = gaps[Math.floor(gaps.length / 2)];
  const withBreaks: Record<string, unknown>[] = [];
  points.forEach((p, i) => {
    if (i > 0 && p.t - points[i - 1].t > typicalGap * GAP_FACTOR) {
      withBreaks.push({ t: points[i - 1].t + typicalGap });
    }
    withBreaks.push(p);
  });

  const now = Date.now();
  const domain = range ?? [now - windowMinutes * 60_000, now];
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={withBreaks} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid stroke="#f1f5f9" vertical={false} />
        <XAxis
          dataKey="t"
          type="number"
          scale="time"
          domain={domain}
          tickFormatter={(t: number) => formatTime(new Date(t).toISOString())}
          tick={{ fontSize: 11, fill: "#64748b" }}
          tickLine={false}
          axisLine={false}
          minTickGap={40}
        />
        <YAxis
          domain={[0, yMax ?? "auto"]}
          tickFormatter={formatValue}
          tick={{ fontSize: 11, fill: "#64748b" }}
          tickLine={false}
          axisLine={false}
          width={76}
        />
        <Tooltip
          labelFormatter={(t) => formatDateTime(new Date(Number(t)).toISOString())}
          formatter={(value, name) => [formatValue(Number(value)), name]}
          contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: "#e2e8f0" }}
        />
        {highlight && (
          <ReferenceArea
            x1={highlight.from}
            x2={highlight.to}
            fill="#ef4444"
            fillOpacity={0.08}
            stroke="#ef4444"
            strokeOpacity={0.3}
            strokeDasharray="3 3"
            label={{ value: highlight.label, position: "insideBottom", fontSize: 11, fill: "#b91c1c" }}
          />
        )}
        {markers.map((m) => (
          <ReferenceLine
            key={`${m.at}-${m.label}`}
            x={m.at}
            stroke="#64748b"
            strokeDasharray="2 3"
            label={{ value: m.label, position: "insideTopLeft", fontSize: 10, fill: "#475569" }}
          />
        ))}
        {series.map((s) => (
          <Area
            key={s.key}
            type="linear"
            dataKey={s.key}
            name={s.label}
            stroke={s.color}
            fill={s.color}
            fillOpacity={0.08}
            strokeWidth={1.75}
            dot={false}
            isAnimationActive={false}
            connectNulls={false} // missing values (failed checks, gaps) break the line
          />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
}
