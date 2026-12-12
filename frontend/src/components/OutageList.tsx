// List of outages (incidents) for one monitor or server.
import type { Incident } from "../api";
import { formatDateTime, formatDuration } from "../format";

export function OutageList({ incidents }: { incidents: Incident[] }) {
  if (incidents.length === 0) {
    return <p className="text-sm text-slate-500">No outages recorded. 🎉</p>;
  }
  return (
    <ul className="divide-y divide-slate-100 text-sm">
      {incidents.map((i) => (
        <li key={i.id} className="flex flex-wrap justify-between gap-2 py-2">
          <span>
            {formatDateTime(i.started_at)} · <span className="text-slate-600">{i.reason}</span>
          </span>
          <span className={i.resolved_at ? "text-slate-500" : "font-medium text-red-600"}>
            {i.resolved_at
              ? `lasted ${formatDuration(i.duration_seconds)}`
              : `ongoing for ${formatDuration(i.duration_seconds)}`}
          </span>
        </li>
      ))}
    </ul>
  );
}
