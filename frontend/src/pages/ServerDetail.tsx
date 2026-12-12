// One server in detail: current health, resource graphs and its outages.
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api } from "../api";
import { usePolling } from "../hooks/usePolling";
import { formatBytes, formatDuration, formatPercent, formatRate, timeAgo } from "../format";
import { TimeSeriesChart } from "../components/TimeSeriesChart";
import { OutageList } from "../components/OutageList";
import { Button, Card, ErrorBanner, RangePicker, SectionHeader, Stat, StatusBadge, UsageBar } from "../components/ui";

export function ServerDetail() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const [minutes, setMinutes] = useState(60);
  const servers = usePolling(api.servers);
  const metrics = usePolling(() => api.serverMetrics(id, minutes), 5000, `${id}-${minutes}`);
  const incidents = usePolling(api.incidents, 15000);

  const server = servers.data?.find((s) => s.id === id);
  if (servers.data && !server) {
    return <p className="text-sm text-slate-500">Server not found. <Link to="/" className="underline">Back to overview</Link></p>;
  }
  if (!server) return <ErrorBanner message={servers.error} />;

  const myIncidents = (incidents.data ?? []).filter((i) => i.server_id === id);
  const data = metrics.data ?? [];
  // Load per core: 1.0 means every core is busy. Above 1.0, work is queueing.
  const loadPerCore = server.load_1m != null && server.cpu_cores ? server.load_1m / server.cpu_cores : null;

  async function remove() {
    if (!confirm(`Delete "${server!.name}" and all its history? Its agent will stop being accepted.`)) return;
    await api.deleteServer(id);
    navigate("/");
  }

  return (
    <div>
      <ErrorBanner message={servers.error ?? metrics.error} />
      <Link to="/" className="text-sm text-slate-500 hover:underline">← Overview</Link>

      <div className="mt-2 mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold">{server.name}</h1>
            <StatusBadge status={server.status} />
          </div>
          <p className="mt-1 text-sm text-slate-500">
            {server.hostname
              ? `${server.hostname} · ${server.os} · ${server.cpu_cores} CPU cores · last report ${timeAgo(server.last_seen_at)}`
              : "Waiting for the agent's first report"}
          </p>
        </div>
        <Button variant="danger" onClick={remove}>Delete server</Button>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-5">
        <Stat label="CPU" value={formatPercent(server.cpu_percent)} hint={<UsageBar value={server.cpu_percent} />} />
        <Stat
          label="Memory"
          value={formatPercent(server.memory_percent)}
          hint={`${formatBytes(server.memory_used_bytes)} of ${formatBytes(server.memory_total_bytes)}`}
        />
        <Stat
          label="Disk"
          value={formatPercent(server.disk_percent)}
          hint={`${formatBytes(server.disk_used_bytes)} of ${formatBytes(server.disk_total_bytes)}`}
        />
        <Stat
          label="Load (1 min)"
          value={server.load_1m ?? "–"}
          hint={
            loadPerCore == null ? undefined : (
              <span className={loadPerCore > 1 ? "text-amber-700" : ""}>
                {loadPerCore > 1 ? "overloaded: " : ""}
                {loadPerCore.toFixed(2)} per core
              </span>
            )
          }
        />
        <Stat label="Uptime" value={formatDuration(server.uptime_seconds)} hint="since last boot" />
      </div>

      <Card className="mb-6 p-4">
        <SectionHeader title="CPU, memory and disk" action={<RangePicker value={minutes} onChange={setMinutes} />} />
        <TimeSeriesChart
          data={data}
          timeKey="recorded_at"
          series={[
            { key: "cpu_percent", label: "CPU", color: "#2563eb" },
            { key: "memory_percent", label: "Memory", color: "#9333ea" },
            { key: "disk_percent", label: "Disk", color: "#d97706" },
          ]}
          formatValue={(v) => `${Math.round(v)}%`}
          yMax={100}
          windowMinutes={minutes}
        />
        <Legend items={[["CPU", "#2563eb"], ["Memory", "#9333ea"], ["Disk", "#d97706"]]} />
      </Card>

      <Card className="mb-6 p-4">
        <SectionHeader title="Network traffic" />
        <TimeSeriesChart
          data={data}
          timeKey="recorded_at"
          series={[
            { key: "net_rx_bytes_per_sec", label: "Download", color: "#0891b2" },
            { key: "net_tx_bytes_per_sec", label: "Upload", color: "#16a34a" },
          ]}
          formatValue={formatRate}
          windowMinutes={minutes}
          height={180}
        />
        <Legend items={[["Download (received)", "#0891b2"], ["Upload (sent)", "#16a34a"]]} />
      </Card>

      <Card className="p-4">
        <SectionHeader title="Outages" />
        <OutageList incidents={myIncidents} />
      </Card>
    </div>
  );
}

function Legend({ items }: { items: [string, string][] }) {
  return (
    <div className="mt-2 flex gap-4 text-xs text-slate-600">
      {items.map(([label, color]) => (
        <span key={label} className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ background: color }} />
          {label}
        </span>
      ))}
    </div>
  );
}
