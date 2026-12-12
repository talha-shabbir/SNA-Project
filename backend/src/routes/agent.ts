// POST /api/agent/report  <- the agent calls this every ~15 seconds.
//
// The agent sends:  Authorization: Bearer agt_xxxxx   (its secret token)
// plus a JSON body with the server's current health.

import { Router } from "express";
import { z } from "zod";
import { pool } from "../db";
import { hashToken } from "../tokens";
import { resolveIncident } from "../incidents";

export const agentRouter = Router();

const bytes = z.number().nonnegative();
const reportSchema = z.object({
  hostname: z.string().max(255),
  os: z.string().max(255),
  cpu_cores: z.number().int().min(1).max(4096),
  cpu_percent: z.number().min(0).max(100),
  memory_used_bytes: bytes,
  memory_total_bytes: bytes,
  disk_used_bytes: bytes,
  disk_total_bytes: bytes,
  net_rx_bytes_per_sec: bytes.nullable(),
  net_tx_bytes_per_sec: bytes.nullable(),
  load_1m: z.number().nonnegative().nullable(),
  uptime_seconds: bytes,
});

agentRouter.post("/report", async (req, res) => {
  // 1. Who is this? Read the token from the Authorization header.
  const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
  if (!token) {
    res.status(401).json({ error: "Missing token" });
    return;
  }

  // 2. Is the data sane?
  const parsed = reportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid report", details: z.flattenError(parsed.error).fieldErrors });
    return;
  }
  const r = parsed.data;

  // 3. Find the server by token hash, mark it online, and remember what
  //    its status was BEFORE this report (to detect "it came back").
  //    The subquery reads the old row; the UPDATE writes the new one.
  const { rows } = await pool.query(
    `UPDATE servers s
     SET status = 'online', last_seen_at = now(), hostname = $2, os = $3, cpu_cores = $4
     FROM (SELECT id, status FROM servers WHERE token_hash = $1 FOR UPDATE) old
     WHERE s.id = old.id
     RETURNING s.id, s.name, old.status AS previous_status`,
    [hashToken(token), r.hostname, r.os, r.cpu_cores],
  );
  const server = rows[0];
  if (!server) {
    res.status(401).json({ error: "Invalid token" });
    return;
  }

  // 4. Save the metrics.
  await pool.query(
    `INSERT INTO server_metrics (server_id, cpu_percent, memory_used_bytes, memory_total_bytes,
       disk_used_bytes, disk_total_bytes, net_rx_bytes_per_sec, net_tx_bytes_per_sec, load_1m, uptime_seconds)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [server.id, r.cpu_percent, r.memory_used_bytes, r.memory_total_bytes, r.disk_used_bytes,
     r.disk_total_bytes, r.net_rx_bytes_per_sec, r.net_tx_bytes_per_sec, r.load_1m, r.uptime_seconds],
  );

  // 5. It was offline and now it's reporting again -> outage is over.
  if (server.previous_status === "offline") {
    await resolveIncident({ kind: "server", id: server.id, name: server.name });
  }

  res.status(204).end();
});
