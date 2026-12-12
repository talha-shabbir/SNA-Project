// One monitor in detail: graph, recent checks and its outages.
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api } from "../api";
import { usePolling } from "../hooks/usePolling";
import { formatDateTime, formatDuration, formatPercent, timeAgo } from "../format";
import { TimeSeriesChart } from "../components/TimeSeriesChart";
import { Button, Card, ErrorBanner, RANGES, RangePicker, SectionHeader, Stat, StatusBadge } from "../components/ui";

const TYPE_LABEL = { http: "Website (HTTP)", ping: "Host (Ping)", tcp: "Port (TCP)" } as const;

export function MonitorDetail() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const [minutes, setMinutes] = useState(60);
  const monitors = usePolling(api.monitors);
  const checks = usePolling(() => api.monitorChecks(id, minutes), 5000, `${id}-${minutes}`);
  const incidents = usePolling(api.incidents, 15000);

  const monitor = monitors.data?.find((m) => m.id === id);
  if (monitors.data && !monitor) {
    return <p className="text-sm text-slate-500">Monitor not found. <Link to="/" className="underline">Back to overview</Link></p>;
  }
  if (!monitor) return <ErrorBanner message={monitors.error} />;

  const newestFirst = checks.data ?? [];
  const oldestFirst = [...newestFirst].reverse();
  const upChecks = newestFirst.filter((c) => c.response_time_ms != null);
  const avg = upChecks.length
    ? Math.round(upChecks.reduce((sum, c) => sum + c.response_time_ms!, 0) / upChecks.length)
    : null;
  const myIncidents = (incidents.data ?? []).filter((i) => i.monitor_id === id);

  async function remove() {
    if (!confirm(`Delete "${monitor!.name}" and all its history?`)) return;
    await api.deleteMonitor(id);
    navigate("/");
  }

  return (
    <div>
      <ErrorBanner message={monitors.error ?? checks.error} />
      <Link to="/" className="text-sm text-slate-500 hover:underline">← Overview</Link>

      <div className="mt-2 mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold">{monitor.name}</h1>
            <StatusBadge status={monitor.status} />
          </div>
          <p className="mt-1 text-sm text-slate-500">
            {TYPE_LABEL[monitor.type]} · {monitor.target} · every {formatDuration(monitor.interval_seconds)}
          </p>
          {monitor.status === "down" && monitor.last_error && (
            <p className="mt-1 text-sm text-red-600">{monitor.last_error}</p>
          )}
        </div>
        <Button variant="danger" onClick={remove}>Delete monitor</Button>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label="Current response" value={monitor.last_response_time_ms == null ? "–" : `${monitor.last_response_time_ms} ms`} />
        <Stat label="Average response" value={avg == null ? "–" : `${avg} ms`} hint={`last ${RANGES.find((r) => r.minutes === minutes)?.label}`} />
        <Stat label="Uptime (24h)" value={formatPercent(monitor.uptime_24h)} />
        {monitor.type === "ping" ? (
          <Stat label="Packet loss" value={formatPercent(monitor.last_packet_loss)} />
        ) : (
          <Stat label="Last checked" value={<span className="text-lg">{timeAgo(monitor.last_checked_at)}</span>} />
        )}
      </div>

      <Card className="mb-6 p-4">
        <SectionHeader
          title={monitor.type === "ping" ? "Latency" : "Response time"}
          action={<RangePicker value={minutes} onChange={setMinutes} />}
        />
        <TimeSeriesChart
          data={oldestFirst}
          timeKey="checked_at"
          series={[{ key: "response_time_ms", label: "Response time", color: "#2563eb" }]}
          formatValue={(v) => `${Math.round(v)} ms`}
          windowMinutes={minutes}
        />
        {monitor.type === "ping" && (
          <>
            <h3 className="mt-6 mb-2 text-sm font-medium">Packet loss</h3>
            <TimeSeriesChart
              data={oldestFirst}
              timeKey="checked_at"
              series={[{ key: "packet_loss", label: "Packet loss", color: "#dc2626" }]}
              formatValue={(v) => `${Math.round(v)}%`}
              yMax={100}
              height={140}
              windowMinutes={minutes}
            />
          </>
        )}
      </Card>

      <Card className="mb-6 p-4">
        <SectionHeader title="Recent checks" />
        {/* One small bar per check: green = up, red = down. Newest on the right. */}
        <div className="mb-4 flex h-8 items-end gap-0.5">
          {oldestFirst.slice(-60).map((c) => (
            <div
              key={c.checked_at}
              title={`${formatDateTime(c.checked_at)}: ${c.is_up ? "up" : c.error}`}
              className={`h-full flex-1 rounded-sm ${c.is_up ? "bg-emerald-400" : "bg-red-500"}`}
            />
          ))}
        </div>
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-slate-500">
            <tr>
              <th className="py-1.5 font-medium">Time</th>
              <th className="py-1.5 font-medium">Result</th>
              <th className="py-1.5 text-right font-medium">Response</th>
              <th className="py-1.5 pl-6 font-medium">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {newestFirst.slice(0, 10).map((c) => (
              <tr key={c.checked_at}>
                <td className="py-1.5 text-slate-600">{formatDateTime(c.checked_at)}</td>
                <td className="py-1.5"><StatusBadge status={c.is_up ? "up" : "down"} /></td>
                <td className="py-1.5 text-right tabular-nums">{c.response_time_ms == null ? "–" : `${c.response_time_ms} ms`}</td>
                <td className="py-1.5 pl-6 text-slate-600">
                  {c.error ??
                    (c.status_code != null ? `HTTP ${c.status_code}` : c.packet_loss != null ? `${c.packet_loss}% packet loss` : "Port open")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card className="p-4">
        <SectionHeader title="Outages" />
        {myIncidents.length === 0 ? (
          <p className="text-sm text-slate-500">No outages recorded. 🎉</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm">
            {myIncidents.map((i) => (
              <li key={i.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  {formatDateTime(i.started_at)} · <span className="text-slate-600">{i.reason}</span>
                </span>
                <span className={i.resolved_at ? "text-slate-500" : "font-medium text-red-600"}>
                  {i.resolved_at ? `lasted ${formatDuration(i.duration_seconds)}` : `ongoing for ${formatDuration(i.duration_seconds)}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
