// Small building blocks reused on every page, so they all look the same.
import type { ButtonHTMLAttributes, ReactNode } from "react";

type Status = "up" | "online" | "down" | "offline" | "pending";

const STATUS_STYLE: Record<Status, { dot: string; badge: string; label: string }> = {
  up: { dot: "bg-emerald-500", badge: "bg-emerald-50 text-emerald-700", label: "Up" },
  online: { dot: "bg-emerald-500", badge: "bg-emerald-50 text-emerald-700", label: "Online" },
  down: { dot: "bg-red-500", badge: "bg-red-50 text-red-700", label: "Down" },
  offline: { dot: "bg-red-500", badge: "bg-red-50 text-red-700", label: "Offline" },
  pending: { dot: "bg-slate-400", badge: "bg-slate-100 text-slate-600", label: "Waiting" },
};

export function StatusBadge({ status }: { status: Status }) {
  const s = STATUS_STYLE[status];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${s.badge}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-slate-200 bg-white ${className}`}>{children}</div>;
}

export function SectionHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h2 className="text-base font-semibold">{title}</h2>
      {action}
    </div>
  );
}

// A single number with a label, e.g. "Avg response  230 ms"
export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <Card className="p-4">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
    </Card>
  );
}

// A horizontal bar for percentages (CPU, RAM, disk). Turns amber at 75%
// and red at 90%, the usual "warning" and "critical" levels.
export function UsageBar({ value }: { value: number | null }) {
  const pct = value ?? 0;
  const color = pct >= 90 ? "bg-red-500" : pct >= 75 ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(pct, 100)}%` }} />
    </div>
  );
}

// Choose how much history the graphs show.
export const RANGES = [
  { minutes: 60, label: "1h" },
  { minutes: 360, label: "6h" },
  { minutes: 1440, label: "24h" },
];

export function RangePicker({ value, onChange }: { value: number; onChange: (minutes: number) => void }) {
  return (
    <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5">
      {RANGES.map((r) => (
        <button
          key={r.minutes}
          onClick={() => onChange(r.minutes)}
          className={`rounded px-2.5 py-1 text-xs font-medium ${
            value === r.minutes ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          {r.label}
        </button>
      ))}
    </div>
  );
}

export function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
      Can't reach the API: {message}. Is the backend running?
    </div>
  );
}

export function Button({
  children,
  variant = "primary",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" }) {
  const styles = {
    primary: "bg-slate-900 text-white hover:bg-slate-700",
    secondary: "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
    danger: "border border-red-200 bg-white text-red-600 hover:bg-red-50",
  };
  return (
    <button
      {...props}
      className={`rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-50 ${styles[variant]} ${props.className ?? ""}`}
    >
      {children}
    </button>
  );
}
