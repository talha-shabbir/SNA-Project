// REST API for outage investigations.
//   GET    /api/investigations/discover?host=web.whatsapp.com
//                                    find the network (AS) and RIPE Atlas
//                                    measurements for a service
//   GET    /api/investigations       list saved investigations
//   POST   /api/investigations       save one
//   GET    /api/investigations/:id   one investigation + its timeline, evidence and verdict
//   DELETE /api/investigations/:id   remove one
//   POST   /api/investigations/:id/events             add a timeline entry (status page, news...)
//   DELETE /api/investigations/:id/events/:eventId    remove one

import { lookup } from "node:dns/promises";
import { Router } from "express";
import { z } from "zod";
import { pool } from "../db";
import { HOST_RE } from "./monitors";
import { asHolder, findAtlasMeasurements, networkInfo } from "../ripe";
import { investigate } from "../investigation";

export const investigationsRouter = Router();

const MAX_OUTAGE_HOURS = 48;

const createSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    target: z.string().trim().regex(HOST_RE, "Not a valid hostname (example: web.whatsapp.com)").max(253),
    asn: z.number().int().positive().nullable().default(null),
    ping_msm_id: z.number().int().positive().nullable().default(null),
    traceroute_msm_id: z.number().int().positive().nullable().default(null),
    outage_start: z.iso.datetime({ offset: true }),
    outage_end: z.iso.datetime({ offset: true }),
    notes: z.string().trim().max(2000).nullable().default(null),
  })
  .refine((d) => new Date(d.outage_end) > new Date(d.outage_start), {
    message: "The outage must end after it starts",
    path: ["outage_end"],
  })
  .refine((d) => new Date(d.outage_start) < new Date(), {
    message: "The outage must have started already",
    path: ["outage_start"],
  })
  .refine((d) => +new Date(d.outage_end) - +new Date(d.outage_start) <= MAX_OUTAGE_HOURS * 3600_000, {
    message: `Investigations can cover at most ${MAX_OUTAGE_HOURS} hours`,
    path: ["outage_end"],
  });

const eventSchema = z.object({
  happened_at: z.iso.datetime({ offset: true }),
  source: z.string().trim().min(1).max(100),
  description: z.string().trim().min(1).max(1000),
  url: z
    .url({ protocol: /^https?$/, error: "Link must start with http:// or https://" })
    .max(1000)
    .nullable()
    .default(null),
});

function parseId(raw: string): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// "web.whatsapp.com" -> "whatsapp", "bbc.co.uk" -> "bbc": the word most
// likely to appear in the names of measurement targets for this service.
function serviceKeyword(host: string): string {
  const labels = host.toLowerCase().split(".");
  if (labels.length < 2) return labels[0];
  const secondLast = labels[labels.length - 2];
  const generic = ["co", "com", "org", "net", "ac", "edu", "gov"];
  return generic.includes(secondLast) && labels.length >= 3 ? labels[labels.length - 3] : secondLast;
}

investigationsRouter.get("/discover", async (req, res) => {
  const host = String(req.query.host ?? "").trim();
  if (!HOST_RE.test(host)) {
    res.status(400).json({ error: "Not a valid hostname (example: web.whatsapp.com)" });
    return;
  }

  // 1. DNS: hostname -> IP address
  let ip: string;
  try {
    ip = (await lookup(host, { family: 4 })).address;
  } catch {
    res.status(400).json({ error: `Could not resolve ${host} (DNS lookup failed)` });
    return;
  }

  // 2. RIPEstat: IP -> the network (AS) that announces it, and who owns that AS.
  // 3. RIPE Atlas: existing public measurements towards this service.
  const keyword = serviceKeyword(host);
  const [network, measurements] = await Promise.all([networkInfo(ip), findAtlasMeasurements(keyword)]);
  const asn = network.asns[0] ? Number(network.asns[0]) : null;
  const holder = asn ? await asHolder(asn) : null;

  const byProbes = (a: { participant_count: number | null }, b: { participant_count: number | null }) =>
    (b.participant_count ?? 0) - (a.participant_count ?? 0);
  res.json({
    host,
    ip,
    prefix: network.prefix,
    asn,
    holder,
    keyword,
    ping: measurements.filter((m) => m.type === "ping").sort(byProbes),
    traceroute: measurements.filter((m) => m.type === "traceroute").sort(byProbes),
  });
});

investigationsRouter.get("/", async (_req, res) => {
  const { rows } = await pool.query(`SELECT * FROM investigations ORDER BY outage_start DESC`);
  res.json(rows);
});

investigationsRouter.post("/", async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    const flat = z.flattenError(parsed.error);
    const first = Object.values(flat.fieldErrors).flat()[0] ?? flat.formErrors[0];
    res.status(400).json({ error: first ?? "Invalid input", details: flat.fieldErrors });
    return;
  }
  const d = parsed.data;
  const { rows } = await pool.query(
    `INSERT INTO investigations (title, target, asn, ping_msm_id, traceroute_msm_id, outage_start, outage_end, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [d.title, d.target, d.asn, d.ping_msm_id, d.traceroute_msm_id, d.outage_start, d.outage_end, d.notes],
  );
  res.status(201).json(rows[0]);
});

investigationsRouter.get("/:id", async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const { rows } = await pool.query(`SELECT * FROM investigations WHERE id = $1`, [id]);
  if (!rows[0]) {
    res.status(404).json({ error: "Investigation not found" });
    return;
  }
  const inv = rows[0];
  const events = await pool.query(
    `SELECT id, happened_at, source, description, url FROM investigation_events
     WHERE investigation_id = $1 ORDER BY happened_at`,
    [id],
  );
  const evidence = await investigate({
    asn: inv.asn,
    ping_msm_id: inv.ping_msm_id,
    traceroute_msm_id: inv.traceroute_msm_id,
    outage_start: inv.outage_start,
    outage_end: inv.outage_end,
  });
  res.json({ ...inv, events: events.rows, evidence });
});

investigationsRouter.delete("/:id", async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const { rowCount } = await pool.query(`DELETE FROM investigations WHERE id = $1`, [id]);
  if (!rowCount) {
    res.status(404).json({ error: "Investigation not found" });
    return;
  }
  res.status(204).end();
});

investigationsRouter.post("/:id/events", async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const parsed = eventSchema.safeParse(req.body);
  if (!parsed.success) {
    const first = Object.values(z.flattenError(parsed.error).fieldErrors).flat()[0];
    res.status(400).json({ error: first ?? "Invalid input" });
    return;
  }
  const { happened_at, source, description, url } = parsed.data;
  // The INSERT ... SELECT only inserts if the investigation exists.
  const { rows } = await pool.query(
    `INSERT INTO investigation_events (investigation_id, happened_at, source, description, url)
     SELECT id, $2, $3, $4, $5 FROM investigations WHERE id = $1
     RETURNING id, happened_at, source, description, url`,
    [id, happened_at, source, description, url],
  );
  if (!rows[0]) {
    res.status(404).json({ error: "Investigation not found" });
    return;
  }
  res.status(201).json(rows[0]);
});

investigationsRouter.delete("/:id/events/:eventId", async (req, res) => {
  const id = parseId(req.params.id);
  const eventId = parseId(req.params.eventId);
  if (!id || !eventId) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const { rowCount } = await pool.query(
    `DELETE FROM investigation_events WHERE id = $1 AND investigation_id = $2`,
    [eventId, id],
  );
  if (!rowCount) {
    res.status(404).json({ error: "Timeline entry not found" });
    return;
  }
  res.status(204).end();
});
