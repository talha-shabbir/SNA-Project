// REST API for servers (machines running our agent).
//   GET    /api/servers              list servers + their latest metrics
//   POST   /api/servers              register a server -> returns its secret token ONCE
//   GET    /api/servers/:id/metrics  recent metrics history (for graphs)
//   DELETE /api/servers/:id          remove a server

import { Router } from "express";
import { z } from "zod";
import { pool } from "../db";
import { generateToken, hashToken } from "../tokens";

export const serversRouter = Router();

function parseId(raw: string): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// Turn raw bytes into percentages in SQL. NULLIF avoids dividing by zero.
const PERCENT_COLUMNS = `
  ROUND((100.0 * memory_used_bytes / NULLIF(memory_total_bytes, 0))::numeric, 1)::float AS memory_percent,
  ROUND((100.0 * disk_used_bytes / NULLIF(disk_total_bytes, 0))::numeric, 1)::float AS disk_percent`;

serversRouter.get("/", async (_req, res) => {
  // Never select token_hash: secrets don't leave the database.
  const { rows } = await pool.query(`
    SELECT s.id, s.name, s.hostname, s.os, s.cpu_cores, s.status, s.last_seen_at, s.created_at,
           latest.*
    FROM servers s
    LEFT JOIN LATERAL (
      SELECT cpu_percent, ${PERCENT_COLUMNS},
             memory_used_bytes, memory_total_bytes, disk_used_bytes, disk_total_bytes,
             net_rx_bytes_per_sec, net_tx_bytes_per_sec, load_1m, uptime_seconds
      FROM server_metrics WHERE server_id = s.id ORDER BY recorded_at DESC LIMIT 1
    ) latest ON true
    ORDER BY s.id`);
  res.json(rows);
});

const createSchema = z.object({ name: z.string().trim().min(1).max(100) });

serversRouter.post("/", async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: z.flattenError(parsed.error).fieldErrors });
    return;
  }
  const token = generateToken();
  const { rows } = await pool.query(
    `INSERT INTO servers (name, token_hash) VALUES ($1, $2)
     RETURNING id, name, status, created_at`,
    [parsed.data.name, hashToken(token)],
  );
  // The plain token is returned only here, once. We can't show it again
  // later because we only kept its hash.
  res.status(201).json({ ...rows[0], token });
});

serversRouter.get("/:id/metrics", async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  // A time window, like the monitor checks endpoint (see monitors.ts).
  const minutes = Math.min(Math.max(Number(req.query.minutes) || 60, 1), 1440);
  const { rows } = await pool.query(
    `SELECT cpu_percent, ${PERCENT_COLUMNS},
            net_rx_bytes_per_sec, net_tx_bytes_per_sec, load_1m, recorded_at
     FROM server_metrics
     WHERE server_id = $1 AND recorded_at > now() - make_interval(mins => $2)
     ORDER BY recorded_at DESC LIMIT 5000`,
    [id, minutes],
  );
  res.json(rows);
});

serversRouter.delete("/:id", async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const { rowCount } = await pool.query(`DELETE FROM servers WHERE id = $1`, [id]);
  if (!rowCount) {
    res.status(404).json({ error: "Server not found" });
    return;
  }
  res.status(204).end();
});
