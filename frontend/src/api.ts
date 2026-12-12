// Everything the dashboard needs from the backend, in one place.
// The types below describe the JSON the API sends back, so TypeScript can
// warn us if we use a field that doesn't exist.

export type MonitorType = "http" | "ping" | "tcp";

export type Monitor = {
  id: number;
  name: string;
  type: MonitorType;
  target: string;
  interval_seconds: number;
  status: "pending" | "up" | "down";
  last_checked_at: string | null;
  created_at: string;
  last_response_time_ms: number | null;
  last_packet_loss: number | null;
  last_error: string | null;
  uptime_24h: number | null;
};

export type Check = {
  is_up: boolean;
  response_time_ms: number | null;
  status_code: number | null;
  packet_loss: number | null;
  error: string | null;
  checked_at: string;
};

export type Server = {
  id: number;
  name: string;
  hostname: string | null;
  os: string | null;
  cpu_cores: number | null;
  status: "pending" | "online" | "offline";
  last_seen_at: string | null;
  created_at: string;
  // latest metrics (null until the agent's first report)
  cpu_percent: number | null;
  memory_percent: number | null;
  disk_percent: number | null;
  memory_used_bytes: number | null;
  memory_total_bytes: number | null;
  disk_used_bytes: number | null;
  disk_total_bytes: number | null;
  net_rx_bytes_per_sec: number | null;
  net_tx_bytes_per_sec: number | null;
  load_1m: number | null;
  uptime_seconds: number | null;
};

export type ServerMetric = {
  cpu_percent: number;
  memory_percent: number;
  disk_percent: number;
  net_rx_bytes_per_sec: number | null;
  net_tx_bytes_per_sec: number | null;
  load_1m: number | null;
  recorded_at: string;
};

export type Incident = {
  id: number;
  kind: "monitor" | "server";
  monitor_id: number | null;
  server_id: number | null;
  name: string;
  reason: string | null;
  started_at: string;
  resolved_at: string | null;
  duration_seconds: number;
};

// One helper for every request: sends JSON, and turns API errors into
// JavaScript errors carrying the API's own message (e.g. "Not a valid URL").
async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? `Request failed (HTTP ${res.status})`);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

export const api = {
  monitors: () => request<Monitor[]>("/monitors"),
  monitorChecks: (id: number, minutes = 60) => request<Check[]>(`/monitors/${id}/checks?minutes=${minutes}`),
  createMonitor: (data: { name: string; type: MonitorType; target: string; interval_seconds: number }) =>
    request<Monitor>("/monitors", { method: "POST", body: JSON.stringify(data) }),
  deleteMonitor: (id: number) => request<void>(`/monitors/${id}`, { method: "DELETE" }),

  servers: () => request<Server[]>("/servers"),
  serverMetrics: (id: number, minutes = 60) =>
    request<ServerMetric[]>(`/servers/${id}/metrics?minutes=${minutes}`),
  createServer: (name: string) =>
    request<Server & { token: string }>("/servers", { method: "POST", body: JSON.stringify({ name }) }),
  deleteServer: (id: number) => request<void>(`/servers/${id}`, { method: "DELETE" }),

  incidents: () => request<Incident[]>("/incidents"),
};
