// Every outage, across all monitors and servers, newest first.
import { useState } from "react";
import { Link } from "react-router";
import { api, type Incident } from "../api";
import { usePolling } from "../hooks/usePolling";
import { formatDateTime, formatDuration } from "../format";
import { Card, ErrorBanner, Stat } from "../components/ui";

type Filter = "all" | "open" | "resolved";

export function Incidents() {
  const incidents = usePolling(api.incidents);
  const [filter, setFilter] = useState<Filter>("all");

  const all = incidents.data ?? [];
  const open = all.filter((i) => !i.resolved_at);
  const shown = filter === "open" ? open : filter === "resolved" ? all.filter((i) => i.resolved_at) : all;
  const totalDowntime = all.reduce((sum, i) => sum + i.duration_seconds, 0);

  return (
    <div>
      <ErrorBanner message={incidents.error} />
      <h1 className="mb-6 text-2xl font-semibold">Incidents</h1>

      <div className="mb-6 grid grid-cols-3 gap-4">
        <Stat label="Ongoing" value={<span className={open.length ? "text-red-600" : ""}>{open.length}</span>} />
        <Stat label="Total recorded" value={all.length} hint="latest 50 shown" />
        <Stat label="Total downtime" value={formatDuration(totalDowntime)} />
      </div>

      <div className="mb-3 flex gap-1">
        {(["all", "open", "resolved"] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium capitalize ${
              filter === f ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-200"
            }`}
          >
            {f === "open" ? "Ongoing" : f}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <Card className="p-6 text-center text-sm text-slate-500">
          {incidents.loading ? "Loading…" : "Nothing here. Everything has been running smoothly."}
        </Card>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium">State</th>
                <th className="px-4 py-2 font-medium">Affected</th>
                <th className="px-4 py-2 font-medium">Reason</th>
                <th className="px-4 py-2 font-medium">Started</th>
                <th className="px-4 py-2 text-right font-medium">Duration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((i) => (
                <IncidentRow key={i.id} incident={i} />
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

function IncidentRow({ incident: i }: { incident: Incident }) {
  const link = i.kind === "monitor" ? `/monitors/${i.monitor_id}` : `/servers/${i.server_id}`;
  return (
    <tr className="hover:bg-slate-50">
      <td className="px-4 py-2.5">
        {i.resolved_at ? (
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">Resolved</span>
        ) : (
          <span className="rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-700">Ongoing</span>
        )}
      </td>
      <td className="px-4 py-2.5">
        <Link to={link} className="font-medium hover:underline">{i.name}</Link>
        <div className="text-xs text-slate-500">{i.kind === "monitor" ? "Monitor" : "Server"}</div>
      </td>
      <td className="px-4 py-2.5 text-slate-600">{i.reason}</td>
      <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">{formatDateTime(i.started_at)}</td>
      <td className={`whitespace-nowrap px-4 py-2.5 text-right tabular-nums ${i.resolved_at ? "" : "font-medium text-red-600"}`}>
        {formatDuration(i.duration_seconds)}
      </td>
    </tr>
  );
}
