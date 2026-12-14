// Outage investigation: given a service and the time users said it was down,
// collect evidence from the global internet for that time window and decide,
// layer by layer, what was working and what wasn't.
//
// The idea is the same as our own monitors (ping = layer 3, HTTP = layer 7),
// but the measurements come from RIPE's probes around the world instead of
// from our server, so it also works for outages that happened in the past.

import {
  asHolder,
  networkInfo,
  atlasMeasurement,
  atlasResults,
  bgpActivity,
  routingVisibility,
  type AtlasMeasurement,
  type AtlasPingResult,
  type AtlasTracerouteResult,
} from "./ripe";

export type InvestigationInput = {
  asn: number | null;
  ping_msm_id: number | null;
  traceroute_msm_id: number | null;
  outage_start: Date;
  outage_end: Date;
};

type LayerStatus = "ok" | "degraded" | "failed" | "unknown";
type Layer = { key: string; name: string; status: LayerStatus; summary: string; source: string };

// How much time to show before and after the outage, so "normal" is visible
// next to "during".
const CONTEXT_MS = 3 * 60 * 60_000;

export async function investigate(input: InvestigationInput) {
  const { outage_start: outageStart, outage_end: outageEnd } = input;
  const windowStart = new Date(outageStart.getTime() - CONTEXT_MS);
  const windowEnd = new Date(Math.min(outageEnd.getTime() + CONTEXT_MS, Date.now()));
  const isDuring = (t: number) => t >= outageStart.getTime() && t <= outageEnd.getTime();
  const isBefore = (t: number) => t < outageStart.getTime();

  // The address block (prefix) of the measured server, for BGP withdrawals.
  const prefix = await serverPrefix(input.ping_msm_id ?? input.traceroute_msm_id).catch(() => null);

  // Fetch everything in parallel. If one source fails (RIPE down, bad id),
  // we still show the others: allSettled never throws.
  const [ping, traceroute, bgp, visibility, holder] = await Promise.allSettled([
    input.ping_msm_id ? pingEvidence(input.ping_msm_id, windowStart, windowEnd, isBefore, isDuring) : null,
    input.traceroute_msm_id
      ? tracerouteEvidence(input.traceroute_msm_id, windowStart, windowEnd, outageStart, outageEnd)
      : null,
    input.asn ? bgpEvidence(input.asn, prefix, windowStart, windowEnd, outageStart, outageEnd) : null,
    input.asn ? routingVisibility(input.asn) : null,
    input.asn ? asHolder(input.asn) : null,
  ]);

  const value = <T>(r: PromiseSettledResult<T>) => (r.status === "fulfilled" ? r.value : null);
  const errors = [ping, traceroute, bgp, visibility, holder]
    .filter((r): r is PromiseRejectedResult => r.status === "rejected")
    .map((r) => (r.reason as Error).message);

  const evidence = {
    window: { start: windowStart.toISOString(), end: windowEnd.toISOString() },
    network: input.asn ? { asn: input.asn, holder: value(holder), visibility_now: value(visibility) } : null,
    ping: value(ping),
    traceroute: value(traceroute),
    bgp: value(bgp),
    errors,
  };
  return { ...evidence, verdict: verdict(evidence) };
}

// ---------- Layer 3: ping ----------

async function pingEvidence(
  msmId: number,
  start: Date,
  end: Date,
  isBefore: (t: number) => boolean,
  isDuring: (t: number) => boolean,
) {
  const [measurement, results] = await Promise.all([
    atlasMeasurement(msmId),
    atlasResults<AtlasPingResult>(msmId, start, end),
  ]);

  // Group results into rounds (one round = every probe pinged once), so the
  // graph has one point per round instead of one per probe.
  const bucketSeconds = Math.max(measurement.interval ?? 900, 300);
  const buckets = new Map<number, AtlasPingResult[]>();
  for (const r of results) {
    const key = Math.floor(r.timestamp / bucketSeconds) * bucketSeconds;
    buckets.set(key, [...(buckets.get(key) ?? []), r]);
  }
  const series = [...buckets.entries()]
    .sort(([a], [b]) => a - b)
    .map(([t, rs]) => ({ time: new Date(t * 1000).toISOString(), ...summarizePing(rs) }));

  return {
    measurement: describeMeasurement(measurement),
    series,
    before: summarizePing(results.filter((r) => isBefore(r.timestamp * 1000))),
    during: summarizePing(results.filter((r) => isDuring(r.timestamp * 1000))),
  };
}

function summarizePing(rs: AtlasPingResult[]) {
  const sent = rs.reduce((s, r) => s + r.sent, 0);
  const rcvd = rs.reduce((s, r) => s + r.rcvd, 0);
  const latencies = rs.map((r) => r.avg).filter((v) => v > 0);
  return {
    probes: new Set(rs.map((r) => r.prb_id)).size,
    results: rs.length,
    loss_percent: sent ? round((100 * (sent - rcvd)) / sent) : null,
    latency_ms: latencies.length ? round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null,
  };
}

// ---------- The path: traceroute ----------

type Hop = { hop: number; ip: string | null; rtt_ms: number | null };
type Path = { time: string; reached: boolean; hops: Hop[] };

async function tracerouteEvidence(msmId: number, start: Date, end: Date, outageStart: Date, outageEnd: Date) {
  const [measurement, results] = await Promise.all([
    atlasMeasurement(msmId),
    atlasResults<AtlasTracerouteResult>(msmId, start, end),
  ]);

  // For every probe, compare one traceroute from just before the outage with
  // one from the middle of it. Same route and destination reached = the
  // network path was fine.
  const middle = (outageStart.getTime() + outageEnd.getTime()) / 2 / 1000;
  const byProbe = new Map<number, AtlasTracerouteResult[]>();
  for (const r of results) byProbe.set(r.prb_id, [...(byProbe.get(r.prb_id) ?? []), r]);

  const probes = [...byProbe.entries()]
    .map(([probeId, rs]) => {
      const before = rs
        .filter((r) => r.timestamp * 1000 < outageStart.getTime())
        .sort((a, b) => b.timestamp - a.timestamp)[0];
      const during = rs
        .filter((r) => r.timestamp * 1000 >= outageStart.getTime() && r.timestamp * 1000 <= outageEnd.getTime())
        .sort((a, b) => Math.abs(a.timestamp - middle) - Math.abs(b.timestamp - middle))[0];
      const beforePath = before ? toPath(before) : null;
      const duringPath = during ? toPath(during) : null;
      return {
        probe_id: probeId,
        before: beforePath,
        during: duringPath,
        path_changed: beforePath && duringPath ? routeKey(beforePath) !== routeKey(duringPath) : null,
      };
    })
    .sort((a, b) => a.probe_id - b.probe_id);

  const reachedBefore = probes.filter((p) => p.before?.reached).length;
  const reachedDuring = probes.filter((p) => p.during?.reached).length;
  return {
    measurement: describeMeasurement(measurement),
    probes,
    before: { traced: probes.filter((p) => p.before).length, reached: reachedBefore },
    during: { traced: probes.filter((p) => p.during).length, reached: reachedDuring },
    path_changes: probes.filter((p) => p.path_changed).length,
  };
}

function toPath(r: AtlasTracerouteResult): Path {
  const hops = r.result.map((h) => {
    const replies = (h.result ?? []).filter((x) => x.from);
    const rtts = replies.map((x) => x.rtt).filter((v): v is number => typeof v === "number");
    return { hop: h.hop, ip: replies[0]?.from ?? null, rtt_ms: rtts.length ? round(Math.min(...rtts)) : null };
  });
  const reached = r.destination_ip_responded ?? hops.some((h) => h.ip === r.dst_addr);
  return { time: new Date(r.timestamp * 1000).toISOString(), reached, hops };
}

// The list of routers that answered, in order. Silent hops ("*") are left out,
// because a router not answering once doesn't mean the route changed.
const routeKey = (p: Path) => p.hops.map((h) => h.ip).filter(Boolean).join(">");

// ---------- Routing: BGP ----------

async function bgpEvidence(
  asn: number,
  prefix: string | null,
  start: Date,
  end: Date,
  outageStart: Date,
  outageEnd: Date,
) {
  const [company, server] = await Promise.all([
    bgpActivity(`AS${asn}`, start, end),
    prefix ? bgpActivity(prefix, start, end) : null,
  ]);

  // A time slot counts as "during" if any part of it overlaps the outage.
  const split = ({ slot_seconds, updates }: Awaited<ReturnType<typeof bgpActivity>>) => {
    const SLOT = slot_seconds * 1000;
    const startOf = (r: (typeof updates)[number]) => new Date(r.starttime).getTime();
    return {
      before: updates.filter((r) => startOf(r) + SLOT <= outageStart.getTime()),
      during: updates.filter((r) => startOf(r) + SLOT > outageStart.getTime() && startOf(r) < outageEnd.getTime()),
    };
  };

  // The whole company: how busy was routing? (announcements only, see ripe.ts)
  const c = split(company);
  const announcements = (rows: typeof company.updates) => rows.map((r) => r.announcements);

  // The server's own prefix: was it withdrawn from the internet?
  let serverPrefix = null;
  if (prefix && server) {
    const p = split(server);
    const sum = (rows: typeof server.updates, key: "announcements" | "withdrawals") =>
      rows.reduce((s, r) => s + r[key], 0);
    serverPrefix = {
      prefix,
      withdrawals_before: sum(p.before, "withdrawals"),
      withdrawals_during: sum(p.during, "withdrawals"),
      announcements_during: sum(p.during, "announcements"),
    };
  }

  return {
    slot_minutes: company.slot_seconds / 60,
    series: company.updates.map((u) => ({ starttime: u.starttime, announcements: u.announcements })),
    before: stats(announcements(c.before)),
    during: stats(announcements(c.during)),
    server_prefix: serverPrefix,
  };
}

// Which prefix (address block) the measured server's IP belongs to.
async function serverPrefix(msmId: number | null): Promise<string | null> {
  if (!msmId) return null;
  const m = await atlasMeasurement(msmId);
  if (!m.target_ip) return null;
  return (await networkInfo(m.target_ip)).prefix ?? null;
}

function stats(values: number[]) {
  if (!values.length) return { slots: 0, average: null, max: null, stddev: null };
  const average = values.reduce((a, b) => a + b, 0) / values.length;
  const stddev = Math.sqrt(values.reduce((s, v) => s + (v - average) ** 2, 0) / values.length);
  return { slots: values.length, average: Math.round(average), max: Math.max(...values), stddev: Math.round(stddev) };
}

// ---------- The verdict ----------

type Evidence = {
  ping: Awaited<ReturnType<typeof pingEvidence>> | null;
  traceroute: Awaited<ReturnType<typeof tracerouteEvidence>> | null;
  bgp: Awaited<ReturnType<typeof bgpEvidence>> | null;
  network: { asn: number; holder: string | null; visibility_now: { seeing: number; total: number } | null } | null;
};

function verdict(e: Evidence) {
  const layers: Layer[] = [pingLayer(e), traceLayer(e), bgpLayer(e)];

  const status = (key: string) => layers.find((l) => l.key === key)!.status;
  const known = layers.filter((l) => l.status !== "unknown");
  let conclusion: string;
  if (!known.length) {
    conclusion = "Not enough measurement data for this time window to say which layer failed.";
  } else if (known.every((l) => l.status === "ok")) {
    conclusion =
      "Every network layer we could measure was healthy during the outage: the servers answered pings, " +
      "traceroutes still reached them, and the company's BGP routing was normal. " +
      "So the internet and the network were not the problem. The failure was above them, inside the " +
      "service's own application or backend systems (layer 7), which only the company itself can see.";
  } else if (status("bgp") === "failed" || (status("bgp") === "degraded" && status("ping") !== "ok")) {
    conclusion =
      "The company's BGP routing changed unusually during the outage while its servers became hard to reach. " +
      "That points to a routing failure: the internet partly lost the way to the company's network " +
      "(like the October 2021 Facebook outage).";
  } else if (status("ping") === "failed" || status("traceroute") === "failed") {
    conclusion =
      "The servers stopped answering while BGP routing looked normal. Routes to the company still existed, " +
      "but its servers or its internal network were down (a data-centre or network failure inside the company).";
  } else {
    conclusion =
      "Some network measurements were worse than normal during the outage (see the layers marked degraded), " +
      "but nothing failed completely. The network may have been part of the problem, or only a side effect of it.";
  }
  return { layers, conclusion };
}

function pingLayer({ ping }: Evidence): Layer {
  const base = { key: "ping", name: "Layer 3 · Reachability (ping)", source: "RIPE Atlas ping" };
  if (!ping) return { ...base, status: "unknown", summary: "No ping measurement selected." };
  const { before, during } = ping;
  if (!during.results || during.loss_percent == null) {
    return { ...base, status: "unknown", summary: "No ping results during the outage window." };
  }
  const summary =
    `${fmt(during.loss_percent)}% packet loss and ${fmt(during.latency_ms)} ms average latency from ` +
    `${during.probes} probes during the outage (before: ${fmt(before.loss_percent)}% loss, ${fmt(before.latency_ms)} ms).`;
  if (during.loss_percent >= 50) return { ...base, status: "failed", summary };
  const lossJump = during.loss_percent > (before.loss_percent ?? 0) + 10;
  const slower =
    during.latency_ms != null && before.latency_ms != null && during.latency_ms > before.latency_ms * 1.5 + 20;
  return { ...base, status: lossJump || slower ? "degraded" : "ok", summary };
}

function traceLayer({ traceroute }: Evidence): Layer {
  const base = { key: "traceroute", name: "Layer 3 · Network path (traceroute)", source: "RIPE Atlas traceroute" };
  if (!traceroute) return { ...base, status: "unknown", summary: "No traceroute measurement selected." };
  const { before, during, path_changes } = traceroute;
  if (!during.traced) return { ...base, status: "unknown", summary: "No traceroutes during the outage window." };
  const summary =
    `${during.reached} of ${during.traced} probes reached the server during the outage ` +
    `(before: ${before.reached} of ${before.traced}). ${path_changes} took a slightly different route than ` +
    `before, which is normal: big networks spread traffic over several equal paths.`;
  const rateBefore = before.traced ? before.reached / before.traced : 1;
  const rateDuring = during.reached / during.traced;
  const status: LayerStatus = rateDuring < 0.5 ? "failed" : rateDuring < rateBefore - 0.2 ? "degraded" : "ok";
  return { ...base, status, summary };
}

function bgpLayer({ bgp, network }: Evidence): Layer {
  const base = { key: "bgp", name: "Routing · BGP", source: "RIPEstat" };
  if (!bgp || !network) return { ...base, status: "unknown", summary: "No network (AS number) selected." };
  const { before, during } = bgp;
  if (!during.slots || before.average == null || during.max == null) {
    return { ...base, status: "unknown", summary: "No BGP data for the outage window." };
  }
  const name = network.holder ? `${network.holder} (AS${network.asn})` : `AS${network.asn}`;
  const per = `per ${bgp.slot_minutes} minutes`;
  let summary =
    `${name}: at most ${during.max.toLocaleString("en")} route announcements ${per} during the outage, ` +
    `compared with ${before.average.toLocaleString("en")} ${per} on average before it.`;
  const sp = bgp.server_prefix;
  if (sp) {
    summary +=
      ` The server's own address block ${sp.prefix} was withdrawn ${times(sp.withdrawals_during)} during ` +
      `the outage (${times(sp.withdrawals_before)} in the 3 hours before).`;
  }
  // "Unusual" = far outside the normal slot-to-slot variation, or the
  // server's prefix being withdrawn much more than normal.
  const limit = before.average + 3 * (before.stddev ?? 0);
  const prefixPulled = sp != null && sp.withdrawals_during >= 5 && sp.withdrawals_during > sp.withdrawals_before * 3;
  const status: LayerStatus =
    during.max > limit * 3 || prefixPulled
      ? "failed"
      : during.max > limit && during.max > before.average * 2
        ? "degraded"
        : "ok";
  return { ...base, status, summary };
}

// ---------- helpers ----------

function describeMeasurement(m: AtlasMeasurement) {
  return {
    id: m.id,
    target: m.target,
    target_ip: m.target_ip,
    description: m.description,
    probes: m.participant_count,
    url: `https://atlas.ripe.net/measurements/${m.id}/`,
  };
}

const times = (n: number) => (n === 1 ? "once" : `${n} times`);
const round = (v: number) => Math.round(v * 10) / 10;
const fmt = (v: number | null) => (v == null ? "?" : String(v));
