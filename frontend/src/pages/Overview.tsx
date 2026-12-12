// The home page: everything at a glance, refreshed every 5 seconds.
import { useState } from "react";
import { Link } from "react-router";
import { api, type Monitor, type Server } from "../api";
import { usePolling } from "../hooks/usePolling";
import { formatPercent, formatRate, timeAgo } from "../format";
import { AddMonitorForm } from "../components/AddMonitorForm";
import { AddServerForm } from "../components/AddServerForm";
import { Button, Card, ErrorBanner, SectionHeader, Stat, StatusBadge, UsageBar } from "../components/ui";

const TYPE_LABEL = { http: "HTTP", ping: "Ping", tcp: "TCP" } as const;

export function Overview() {
  const monitors = usePolling(api.monitors);
  const servers = usePolling(api.servers);
  const incidents = usePolling(api.incidents);
  const [adding, setAdding] = useState<"monitor" | "server" | null>(null);

  const m = monitors.data ?? [];
  const s = servers.data ?? [];
  const openIncidents = (incidents.data ?? []).filter((i) => !i.resolved_at).length;
  // Until data has loaded at least once we don't KNOW the counts. Showing
  // "0" or "No monitors yet" would be wrong when the API is just unreachable.
  const unknown = "–";
  const responseTimes = m.map((x) => x.last_response_time_ms).filter((x): x is number => x != null);
  const avgResponse = responseTimes.length
    ? Math.round(responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length)
    : null;

  return (
    <div>
      <ErrorBanner message={monitors.error ?? servers.error} />

      <div className="mb-8 grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label="Monitors up" value={monitors.data ? `${m.filter((x) => x.status === "up").length} / ${m.length}` : unknown} />
        <Stat label="Servers online" value={servers.data ? `${s.filter((x) => x.status === "online").length} / ${s.length}` : unknown} />
        <Stat
          label="Open incidents"
          value={incidents.data ? <span className={openIncidents ? "text-red-600" : ""}>{openIncidents}</span> : unknown}
          hint={<Link to="/incidents" className="hover:underline">View history →</Link>}
        />
        <Stat label="Avg response time" value={avgResponse == null ? "–" : `${avgResponse} ms`} />
      </div>

      <section className="mb-10">
        <SectionHeader
          title="Monitors"
          action={adding !== "monitor" && <Button onClick={() => setAdding("monitor")}>+ Add monitor</Button>}
        />
        {adding === "monitor" && <AddMonitorForm onDone={() => { setAdding(null); monitors.reload(); }} />}
        <MonitorTable monitors={m} loaded={monitors.data !== null} />
      </section>

      <section>
        <SectionHeader
          title="Servers"
          action={adding !== "server" && <Button onClick={() => setAdding("server")}>+ Add server</Button>}
        />
        {adding === "server" && <AddServerForm onDone={() => { setAdding(null); servers.reload(); }} />}
        {servers.data?.length === 0 && (
          <Card className="p-6 text-center text-sm text-slate-500">
            No servers yet. Add one and run the agent on it to see CPU, memory and disk.
          </Card>
        )}
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {s.map((server) => (
            <ServerCard key={server.id} server={server} />
          ))}
        </div>
      </section>
    </div>
  );
}

function MonitorTable({ monitors, loaded }: { monitors: Monitor[]; loaded: boolean }) {
  if (!loaded) return null;
  if (monitors.length === 0) {
    return (
      <Card className="p-6 text-center text-sm text-slate-500">
        No monitors yet. Add a website, host or port to start checking it.
      </Card>
    );
  }
  return (
    <Card className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-slate-200 text-left text-xs text-slate-500">
          <tr>
            <th className="px-4 py-2 font-medium">Status</th>
            <th className="px-4 py-2 font-medium">Name</th>
            <th className="px-4 py-2 font-medium">Type</th>
            <th className="px-4 py-2 text-right font-medium">Response</th>
            <th className="px-4 py-2 text-right font-medium">Packet loss</th>
            <th className="px-4 py-2 text-right font-medium">Uptime 24h</th>
            <th className="px-4 py-2 text-right font-medium">Checked</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {monitors.map((m) => (
            <tr key={m.id} className="hover:bg-slate-50">
              <td className="px-4 py-2.5">
                <StatusBadge status={m.status} />
              </td>
              <td className="px-4 py-2.5">
                <Link to={`/monitors/${m.id}`} className="font-medium hover:underline">
                  {m.name}
                </Link>
                <div className="max-w-xs truncate text-xs text-slate-500">
                  {m.status === "down" && m.last_error ? <span className="text-red-600">{m.last_error}</span> : m.target}
                </div>
              </td>
              <td className="px-4 py-2.5 text-slate-600">{TYPE_LABEL[m.type]}</td>
              <td className="px-4 py-2.5 text-right tabular-nums">
                {m.last_response_time_ms == null ? "–" : `${m.last_response_time_ms} ms`}
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums">
                {m.type === "ping" ? formatPercent(m.last_packet_loss) : ""}
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums">{formatPercent(m.uptime_24h)}</td>
              <td className="px-4 py-2.5 text-right text-xs text-slate-500">{timeAgo(m.last_checked_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function ServerCard({ server }: { server: Server }) {
  const bars = [
    { label: "CPU", value: server.cpu_percent },
    { label: "Memory", value: server.memory_percent },
    { label: "Disk", value: server.disk_percent },
  ];
  return (
    <Link to={`/servers/${server.id}`}>
      <Card className="p-4 transition hover:border-slate-400">
        <div className="mb-3 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate font-medium">{server.name}</div>
            <div className="truncate text-xs text-slate-500">
              {server.hostname ? `${server.hostname} · ${server.os}` : "Waiting for the agent's first report"}
            </div>
          </div>
          <StatusBadge status={server.status} />
        </div>
        <div className="space-y-2">
          {bars.map((b) => (
            <div key={b.label}>
              <div className="mb-0.5 flex justify-between text-xs">
                <span className="text-slate-500">{b.label}</span>
                <span className="tabular-nums">{formatPercent(b.value)}</span>
              </div>
              <UsageBar value={b.value} />
            </div>
          ))}
        </div>
        <div className="mt-3 flex justify-between text-xs text-slate-500">
          <span>
            ↓ {formatRate(server.net_rx_bytes_per_sec)} ↑ {formatRate(server.net_tx_bytes_per_sec)}
          </span>
          <span>seen {timeAgo(server.last_seen_at)}</span>
        </div>
      </Card>
    </Link>
  );
}
