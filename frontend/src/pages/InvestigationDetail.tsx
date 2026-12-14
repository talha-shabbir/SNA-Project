// One investigation: the verdict (which layer failed), the reported timeline
// (status page, news), then the evidence for each layer: ping
// (reachability), traceroute (the path) and BGP (routing).
import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, type Evidence, type LayerStatus, type TimelineEvent, type TracePath } from "../api";
import { usePolling } from "../hooks/usePolling";
import { formatDateTime, formatDuration } from "../format";
import { TimeSeriesChart } from "../components/TimeSeriesChart";
import { Button, Card, ErrorBanner, SectionHeader, Stat } from "../components/ui";

const STATUS_STYLE: Record<LayerStatus | "reported", { icon: string; label: string; className: string }> = {
  ok: { icon: "✓", label: "Working", className: "bg-emerald-50 text-emerald-700" },
  degraded: { icon: "!", label: "Degraded", className: "bg-amber-50 text-amber-700" },
  failed: { icon: "✕", label: "Failed", className: "bg-red-50 text-red-700" },
  unknown: { icon: "?", label: "No data", className: "bg-slate-100 text-slate-600" },
  reported: { icon: "✕", label: "Reported down", className: "bg-red-50 text-red-700" },
};

export function InvestigationDetail() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  // The past doesn't change, so there's no need to reload often.
  const inv = usePolling(() => api.investigation(id), 5 * 60_000, id);

  if (!inv.data) {
    return (
      <div>
        <ErrorBanner message={inv.error} />
        <Link to="/investigations" className="text-sm text-slate-500 hover:underline">← Investigations</Link>
        {!inv.error && (
          <Card className="mt-4 p-6 text-center text-sm text-slate-500">
            Collecting evidence from RIPE Atlas and RIPEstat… (the first time can take a few seconds)
          </Card>
        )}
      </div>
    );
  }

  const { evidence: e, events, ...meta } = inv.data;
  const outageFrom = new Date(meta.outage_start).getTime();
  const outageTo = new Date(meta.outage_end).getTime();
  const range: [number, number] = [new Date(e.window.start).getTime(), new Date(e.window.end).getTime()];
  const highlight = { from: outageFrom, to: outageTo, label: "Outage" };
  // Numbered lines on the charts, matching the numbers in the timeline.
  const markers = events.map((ev, i) => ({ at: new Date(ev.happened_at).getTime(), label: String(i + 1) }));

  async function remove() {
    if (!confirm(`Delete the investigation "${meta.title}"?`)) return;
    await api.deleteInvestigation(id);
    navigate("/investigations");
  }

  return (
    <div>
      <ErrorBanner message={inv.error} />
      <Link to="/investigations" className="text-sm text-slate-500 hover:underline">← Investigations</Link>

      <div className="mt-2 mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{meta.title}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {meta.target}
            {e.network && ` · ${e.network.holder ?? "network"} (AS${e.network.asn})`}
          </p>
          <p className="mt-1 text-sm text-slate-600">
            Down from <b>{formatDateTime(meta.outage_start)}</b> to <b>{formatDateTime(meta.outage_end)}</b> (
            {formatDuration((outageTo - outageFrom) / 1000)}, your local time)
          </p>
        </div>
        <Button variant="danger" onClick={remove}>Delete</Button>
      </div>

      {e.errors.length > 0 && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
          Some data couldn't be loaded: {e.errors.join("; ")}
        </div>
      )}

      <Verdict evidence={e} events={events} />
      <Timeline investigationId={id} events={events} onChange={inv.reload} />

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat
          label="Latency during outage"
          value={e.ping?.during.latency_ms != null ? `${e.ping.during.latency_ms} ms` : "–"}
          hint={e.ping?.before.latency_ms != null ? `before: ${e.ping.before.latency_ms} ms` : undefined}
        />
        <Stat
          label="Packet loss during outage"
          value={e.ping?.during.loss_percent != null ? `${e.ping.during.loss_percent}%` : "–"}
          hint={e.ping?.before.loss_percent != null ? `before: ${e.ping.before.loss_percent}%` : undefined}
        />
        <Stat
          label="Traceroutes reaching the server"
          value={e.traceroute ? `${e.traceroute.during.reached} / ${e.traceroute.during.traced}` : "–"}
          hint={e.traceroute ? `before: ${e.traceroute.before.reached} / ${e.traceroute.before.traced}` : undefined}
        />
        <Stat
          label="BGP withdrawals of the server's prefix"
          value={e.bgp?.server_prefix ? e.bgp.server_prefix.withdrawals_during.toLocaleString() : "–"}
          hint={e.bgp?.server_prefix ? `${e.bgp.server_prefix.prefix}, during the outage` : undefined}
        />
      </div>

      {e.ping && (
        <Card className="mb-6 p-4">
          <SectionHeader title="Layer 3 · Reachability: ping from probes around the world" />
          <p className="mb-3 text-xs text-slate-500">
            Average round trip from {e.ping.measurement.probes ?? "several"} RIPE Atlas probes to{" "}
            {e.ping.measurement.target} ({e.ping.measurement.target_ip}). If the servers or the network had failed,
            latency would jump or the line would stop, and packet loss would rise.
          </p>
          <TimeSeriesChart
            data={e.ping.series}
            timeKey="time"
            series={[{ key: "latency_ms", label: "Latency", color: "#2563eb" }]}
            formatValue={(v) => `${Math.round(v)} ms`}
            range={range}
            highlight={highlight}
            markers={markers}
          />
          <h3 className="mt-6 mb-2 text-sm font-medium">Packet loss</h3>
          <TimeSeriesChart
            data={e.ping.series}
            timeKey="time"
            series={[{ key: "loss_percent", label: "Packet loss", color: "#dc2626" }]}
            formatValue={(v) => `${Math.round(v)}%`}
            yMax={100}
            height={140}
            range={range}
            highlight={highlight}
            markers={markers}
          />
        </Card>
      )}

      {e.bgp && (
        <Card className="mb-6 p-4">
          <SectionHeader title="Routing · BGP updates for the company's network" />
          <p className="mb-3 text-xs text-slate-500">
            BGP is how networks tell each other "send traffic for these addresses to me". These are the route
            announcements for AS{e.network?.asn} seen by RIPE's collectors, per {e.bgp.slot_minutes} minutes. A routing
            failure shows up as a sudden burst, and as the server's address block being withdrawn (pulled from the
            internet).
            {e.network?.visibility_now &&
              ` Right now ${e.network.visibility_now.seeing} of ${e.network.visibility_now.total} RIPE peers can see its routes.`}
            <BgpDataEnd series={e.bgp.series} windowEnd={range[1]} slotMinutes={e.bgp.slot_minutes} />
          </p>
          <TimeSeriesChart
            data={e.bgp.series}
            timeKey="starttime"
            series={[{ key: "announcements", label: "Announcements", color: "#7c3aed" }]}
            formatValue={(v) => Math.round(v).toLocaleString()}
            range={range}
            highlight={highlight}
            markers={markers}
          />
        </Card>
      )}

      {e.traceroute && <Traceroutes traceroute={e.traceroute} />}

      <Card className="p-4">
        <SectionHeader title="Sources" />
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">
          {meta.notes && <li>Outage times: {meta.notes}</li>}
          {e.ping && (
            <li>
              Ping: <ExternalLink href={e.ping.measurement.url}>RIPE Atlas measurement #{e.ping.measurement.id}</ExternalLink>{" "}
              ({e.ping.measurement.description})
            </li>
          )}
          {e.traceroute && (
            <li>
              Traceroute:{" "}
              <ExternalLink href={e.traceroute.measurement.url}>
                RIPE Atlas measurement #{e.traceroute.measurement.id}
              </ExternalLink>
            </li>
          )}
          {e.network && (
            <li>
              Routing:{" "}
              <ExternalLink href={`https://stat.ripe.net/AS${e.network.asn}`}>RIPEstat AS{e.network.asn}</ExternalLink>
            </li>
          )}
        </ul>
      </Card>
    </div>
  );
}

// RIPEstat publishes BGP data a few hours late, so for a recent outage the
// line can stop early. Say so, so it isn't mistaken for missing routes.
function BgpDataEnd({
  series,
  windowEnd,
  slotMinutes,
}: {
  series: { starttime: string }[];
  windowEnd: number;
  slotMinutes: number;
}) {
  const last = series.at(-1);
  if (!last) return null;
  const lastEnd = new Date(last.starttime).getTime() + slotMinutes * 60_000;
  if (windowEnd - lastEnd < 30 * 60_000) return null;
  return (
    <span className="text-amber-700">
      {" "}RIPEstat has only published data up to {formatDateTime(new Date(lastEnd).toISOString())} so far (it lags a
      few hours behind).
    </span>
  );
}

function Verdict({ evidence: e, events }: { evidence: Evidence; events: TimelineEvent[] }) {
  // We can't measure inside the company's applications from outside, so the
  // application layer comes from what was reported: by users, the news, and
  // the company's own status page (see the timeline).
  const sources = [...new Set(events.map((ev) => ev.source))];
  const first = events[0];
  const last = events.at(-1);
  const layer7 =
    first && last
      ? `First reported at ${formatDateTime(first.happened_at)} (${first.source}). Last update at ` +
        `${formatDateTime(last.happened_at)} (${last.source}): ${last.description} ` +
        `${events.length} entries in the timeline below.`
      : "Users could not use the service during this time (news and outage reports).";
  return (
    <Card className="mb-6 p-4">
      <SectionHeader title="Verdict: which layer failed?" />
      <div className="divide-y divide-slate-100">
        <LayerRow
          status="reported"
          name="Layer 7 · Application (the service itself)"
          summary={layer7}
          source={sources.length ? sources.join(", ") : "User reports"}
        />
        {e.verdict.layers.map((l) => (
          <LayerRow key={l.key} status={l.status} name={l.name} summary={l.summary} source={l.source} />
        ))}
      </div>
      <p className="mt-4 rounded-lg bg-slate-900 p-4 text-sm leading-relaxed text-white">{e.verdict.conclusion}</p>
    </Card>
  );
}

const inputClass =
  "w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm focus:border-slate-500 focus:outline-none";

// What was reported during the outage, oldest first, each with its source.
function Timeline({
  investigationId,
  events,
  onChange,
}: {
  investigationId: number;
  events: TimelineEvent[];
  onChange: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [when, setWhen] = useState("");
  const [source, setSource] = useState("");
  const [description, setDescription] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.addTimelineEvent(investigationId, {
        happened_at: new Date(when).toISOString(), // local time -> UTC
        source,
        description,
        url: url.trim() || null,
      });
      setAdding(false);
      setWhen("");
      setSource("");
      setDescription("");
      setUrl("");
      onChange();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function remove(ev: TimelineEvent) {
    if (!confirm("Remove this timeline entry?")) return;
    await api.deleteTimelineEvent(investigationId, ev.id);
    onChange();
  }

  return (
    <Card className="mb-6 p-4">
      <SectionHeader
        title="Timeline: what was reported"
        action={
          !adding && (
            <Button variant="secondary" onClick={() => setAdding(true)}>
              + Add entry
            </Button>
          )
        }
      />
      {events.length === 0 && !adding && (
        <p className="text-sm text-slate-500">
          No entries yet. Add status page updates and news reports, with their source.
        </p>
      )}
      <ol className="space-y-3">
        {events.map((ev, i) => (
          <li key={ev.id} className="flex gap-3 text-sm">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-medium text-white">
              {i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-xs text-slate-500">
                {formatDateTime(ev.happened_at)} ·{" "}
                {ev.url ? <ExternalLink href={ev.url}>{ev.source}</ExternalLink> : ev.source}
              </div>
              <div className="text-slate-800">{ev.description}</div>
            </div>
            <button onClick={() => remove(ev)} className="self-start text-xs text-slate-400 hover:text-red-600">
              Remove
            </button>
          </li>
        ))}
      </ol>
      {adding && (
        <form onSubmit={add} className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
          <label className="text-sm">
            <span className="mb-1 block font-medium">When (your local time)</span>
            <input type="datetime-local" className={inputClass} value={when} onChange={(e) => setWhen(e.target.value)} required />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium">Source</span>
            <input className={inputClass} value={source} onChange={(e) => setSource(e.target.value)} placeholder="Meta status page" required />
          </label>
          <label className="text-sm sm:col-span-2">
            <span className="mb-1 block font-medium">What was reported</span>
            <input className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} required />
          </label>
          <label className="text-sm sm:col-span-2">
            <span className="mb-1 block font-medium">Link (optional)</span>
            <input className={inputClass} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
          </label>
          {error && <p className="text-sm text-red-600 sm:col-span-2">{error}</p>}
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit">Add</Button>
            <Button type="button" variant="secondary" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {events.length > 0 && (
        <p className="mt-3 text-xs text-slate-400">The numbers also appear as dashed lines on the charts below.</p>
      )}
    </Card>
  );
}

function LayerRow({
  status,
  name,
  summary,
  source,
}: {
  status: LayerStatus | "reported";
  name: string;
  summary: string;
  source: string;
}) {
  const s = STATUS_STYLE[status];
  return (
    <div className="flex flex-wrap items-start gap-3 py-3 sm:flex-nowrap">
      <span className={`inline-flex w-36 shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${s.className}`}>
        <span className="font-bold">{s.icon}</span> {s.label}
      </span>
      <div className="min-w-0">
        <div className="text-sm font-medium">{name}</div>
        <div className="text-sm text-slate-600">{summary}</div>
        <div className="text-xs text-slate-400">Source: {source}</div>
      </div>
    </div>
  );
}

function Traceroutes({ traceroute }: { traceroute: NonNullable<Evidence["traceroute"]> }) {
  const probes = traceroute.probes.filter((p) => p.before || p.during);
  const [selected, setSelected] = useState(probes[0]?.probe_id ?? null);
  const probe = probes.find((p) => p.probe_id === selected);

  return (
    <Card className="mb-6 p-4">
      <SectionHeader title="The network path: traceroute before vs during the outage" />
      <p className="mb-3 text-xs text-slate-500">
        A traceroute lists every router ("hop") a packet passes through on its way to {traceroute.measurement.target}.
        If the path had broken, the trace would stop early with "*" (no answer) and never reach the server. Pick a probe
        (a measuring device somewhere in the world):
      </p>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {probes.map((p) => (
          <button
            key={p.probe_id}
            onClick={() => setSelected(p.probe_id)}
            className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
              p.probe_id === selected ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 hover:bg-slate-50"
            }`}
          >
            Probe {p.probe_id} {p.during?.reached ? "✓" : "✕"}
          </button>
        ))}
      </div>
      {probe && (
        <div className="grid gap-4 md:grid-cols-2">
          <PathTable title="Before the outage" path={probe.before} />
          <PathTable title="During the outage" path={probe.during} compareTo={probe.before} />
        </div>
      )}
    </Card>
  );
}

function PathTable({ title, path, compareTo }: { title: string; path: TracePath | null; compareTo?: TracePath | null }) {
  if (!path) {
    return (
      <div className="text-sm text-slate-500">
        <h3 className="mb-2 font-medium text-slate-900">{title}</h3>No traceroute from this probe in that time.
      </div>
    );
  }
  const earlierIps = new Set(compareTo?.hops.map((h) => h.ip));
  return (
    <div>
      <h3 className="mb-1 text-sm font-medium">{title}</h3>
      <p className="mb-2 text-xs text-slate-500">
        {formatDateTime(path.time)} ·{" "}
        {path.reached ? (
          <span className="text-emerald-700">reached the server</span>
        ) : (
          <span className="text-red-600">did not reach the server</span>
        )}
      </p>
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-slate-500">
          <tr>
            <th className="w-10 py-1 font-medium">Hop</th>
            <th className="py-1 font-medium">Router</th>
            <th className="py-1 text-right font-medium">Round trip</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 font-mono text-xs">
          {path.hops.map((h) => {
            // Highlight routers that weren't on the earlier path.
            const changed = compareTo && h.ip && !earlierIps.has(h.ip);
            return (
              <tr key={h.hop} className={changed ? "bg-amber-50" : ""}>
                <td className="py-1 text-slate-500">{h.hop}</td>
                <td className="py-1">{h.ip ?? <span className="text-slate-400">* (no answer)</span>}</td>
                <td className="py-1 text-right tabular-nums">{h.rtt_ms != null ? `${h.rtt_ms} ms` : "–"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {compareTo && <p className="mt-1 text-xs text-slate-400">Highlighted: routers not on the earlier path.</p>}
    </div>
  );
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">
      {children}
    </a>
  );
}
