// Client for two free, public internet-measurement services run by RIPE NCC
// (the regional internet registry for Europe and the Middle East):
//
//   RIPE Atlas  (atlas.ripe.net)  thousands of small "probes" in homes, offices
//                                 and data centres around the world, running
//                                 pings and traceroutes on a schedule. Old
//                                 results are kept, so we can look at the past.
//   RIPEstat    (stat.ripe.net)   facts about the internet's routing: who owns
//                                 an IP address, which network (AS) it belongs
//                                 to, and how much BGP routing activity there was.
//
// No API key is needed for public data. We cache answers in memory, because
// RIPE asks clients not to hammer the service and the past doesn't change.

const ATLAS = "https://atlas.ripe.net/api/v2";
const STAT = "https://stat.ripe.net/data";

type CacheEntry = { expires: number; value: unknown };
const cache = new Map<string, CacheEntry>();

async function getJson<T>(url: string, ttlMs: number): Promise<T> {
  const hit = cache.get(url);
  if (hit && hit.expires > Date.now()) return hit.value as T;

  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`RIPE request failed (HTTP ${res.status}): ${url}`);
  const value = (await res.json()) as T;
  cache.set(url, { expires: Date.now() + ttlMs, value });
  return value;
}

// Data about a time window that ended more than an hour ago won't change any
// more, so keep it for a day. Recent data: only a few minutes.
function ttlFor(end: Date): number {
  return Date.now() - end.getTime() > 60 * 60_000 ? 24 * 60 * 60_000 : 5 * 60_000;
}

const seconds = (d: Date) => Math.floor(d.getTime() / 1000);
// RIPEstat wants times like 2026-12-14T04:00 (UTC, no seconds)
const statTime = (d: Date) => d.toISOString().slice(0, 16);

// ---------- RIPE Atlas ----------

export type AtlasMeasurement = {
  id: number;
  type: string; // "ping", "traceroute", ...
  target: string;
  target_ip: string | null;
  description: string | null;
  interval: number | null; // seconds between rounds
  participant_count: number | null; // how many probes take part
};

export async function atlasMeasurement(id: number): Promise<AtlasMeasurement> {
  return getJson(
    `${ATLAS}/measurements/${id}/?fields=id,type,target,target_ip,description,interval,participant_count`,
    60 * 60_000,
  );
}

// Public ping/traceroute measurements whose target name contains `keyword`
// (e.g. "whatsapp"), so the user doesn't need to know measurement ids.
// Only ongoing ones (status 2): they have results for recent outages.
export async function findAtlasMeasurements(keyword: string): Promise<AtlasMeasurement[]> {
  const url =
    `${ATLAS}/measurements/?target__contains=${encodeURIComponent(keyword)}` +
    `&type__in=ping,traceroute&status=2&is_public=true&page_size=50` +
    `&fields=id,type,target,target_ip,description,interval,participant_count`;
  const body = await getJson<{ results: AtlasMeasurement[] }>(url, 60 * 60_000);
  return body.results;
}

// One ping round from one probe: it sent N packets and got some back.
export type AtlasPingResult = {
  prb_id: number; // probe id
  timestamp: number; // unix seconds
  sent: number;
  rcvd: number;
  avg: number; // average round trip in ms, -1 if nothing came back
};

// One traceroute from one probe. Each hop lists the replies to the
// (usually 3) packets sent with that TTL: who answered and how fast,
// or { x: "*" } if nobody answered in time.
export type AtlasTracerouteResult = {
  prb_id: number;
  timestamp: number;
  dst_addr: string;
  destination_ip_responded?: boolean;
  result: { hop: number; result?: { from?: string; rtt?: number; x?: string }[] }[];
};

export async function atlasResults<T>(id: number, start: Date, end: Date): Promise<T[]> {
  const url = `${ATLAS}/measurements/${id}/results/?start=${seconds(start)}&stop=${seconds(end)}&format=json`;
  return getJson<T[]>(url, ttlFor(end));
}

// ---------- RIPEstat ----------

// Who announces this IP to the internet: the AS number and the prefix.
export async function networkInfo(ip: string): Promise<{ asns: string[]; prefix: string }> {
  const body = await getJson<{ data: { asns: string[]; prefix: string } }>(
    `${STAT}/network-info/data.json?resource=${encodeURIComponent(ip)}`,
    60 * 60_000,
  );
  return body.data;
}

// The organisation behind an AS number, e.g. 32934 -> "FACEBOOK - Meta Platforms, Inc."
export async function asHolder(asn: number): Promise<string> {
  const body = await getJson<{ data: { holder: string } }>(
    `${STAT}/as-overview/data.json?resource=AS${asn}`,
    24 * 60 * 60_000,
  );
  return body.data.holder;
}

// BGP routing messages, counted per time slot, as seen by RIPE's route
// collectors. `resource` is an AS ("AS32934": all of a company's networks) or
// one prefix ("157.240.205.0/24": one block of addresses).
// A sudden burst means routes were changing: being moved or pulled from the
// internet. Withdrawals can only be counted for a prefix, because a withdrawal
// message only names the addresses, not the AS that used to announce them.
export type BgpActivity = { starttime: string; announcements: number; withdrawals: number };

// RIPEstat picks the slot size itself (10 minutes for a few hours of data,
// 1 hour for a day or two), so we return it along with the counts.
export async function bgpActivity(
  resource: string,
  start: Date,
  end: Date,
): Promise<{ slot_seconds: number; updates: BgpActivity[] }> {
  const body = await getJson<{
    data: {
      sampling_period: number;
      updates: { starttime: string; announcements: number | null; withdrawals: number | null }[];
    };
  }>(
    `${STAT}/bgp-update-activity/data.json?resource=${encodeURIComponent(resource)}&starttime=${statTime(start)}&endtime=${statTime(end)}`,
    ttlFor(end),
  );
  // RIPEstat leaves a count out (null) when it was zero.
  return {
    slot_seconds: body.data.sampling_period,
    updates: body.data.updates.map((u) => ({
      starttime: u.starttime + "Z",
      announcements: u.announcements ?? 0,
      withdrawals: u.withdrawals ?? 0,
    })),
  };
}

// Right now: how many of RIPE's BGP peers (routers around the world that
// share their routing tables with RIPE) can see this AS's routes.
export async function routingVisibility(asn: number): Promise<{ seeing: number; total: number }> {
  const body = await getJson<{
    data: { visibility: { v4: { ris_peers_seeing: number; total_ris_peers: number } } };
  }>(`${STAT}/routing-status/data.json?resource=AS${asn}`, 10 * 60_000);
  const v4 = body.data.visibility.v4;
  return { seeing: v4.ris_peers_seeing, total: v4.total_ris_peers };
}
