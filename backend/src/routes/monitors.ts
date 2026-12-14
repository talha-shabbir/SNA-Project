// REST API for monitors.
//   GET    /api/monitors             list all monitors + latest stats
//   POST   /api/monitors             add a monitor
//   GET    /api/monitors/:id/checks  recent check history (for graphs)
//   DELETE /api/monitors/:id         remove a monitor

import { Router } from "express";
import { z } from "zod";
import { pool } from "../db";

export const monitorsRouter = Router();

// Hostname or IPv4 address. Must not start with "-" so it can never be
// mistaken for a command-line option by `ping`.
export const HOST_RE = /^[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?$/;

const createSchema = z.object({
  name: z.string().trim().min(1).max(100),
  type: z.enum(["http", "ping", "tcp"]),
  target: z.string().trim().min(1).max(500),
  interval_seconds: z.number().int().min(10).max(3600).default(60),
});

// Returns an error message, or null if the target is valid for its type.
function validateTarget(type: "http" | "ping" | "tcp", target: string): string | null {
  if (type === "http") {
    try {
      const url = new URL(target);
      if (url.protocol !== "http:" && url.protocol !== "https:") return "URL must start with http:// or https://";
      return null;
    } catch {
      return "Not a valid URL (example: https://example.com)";
    }
  }
  if (type === "ping") {
    return HOST_RE.test(target) ? null : "Not a valid hostname or IP (example: 8.8.8.8)";
  }
  // tcp
  const i = target.lastIndexOf(":");
  const host = target.slice(0, i);
  const port = Number(target.slice(i + 1));
  if (i < 1 || !HOST_RE.test(host)) return "Use the format host:port (example: example.com:443)";
  if (!Number.isInteger(port) || port < 1 || port > 65535) return "Port must be between 1 and 65535";
  return null;
}

function parseId(raw: string): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

monitorsRouter.get("/", async (_req, res) => {
  // For each monitor also fetch: its latest check, and its uptime % over 24h.
  // LATERAL = "run this subquery once per monitor row".
  const { rows } = await pool.query(`
    SELECT m.*,
           last.response_time_ms AS last_response_time_ms,
           last.packet_loss      AS last_packet_loss,
           last.error            AS last_error,
           stats.uptime_24h
    FROM monitors m
    LEFT JOIN LATERAL (
      SELECT response_time_ms, packet_loss, error FROM checks
      WHERE monitor_id = m.id ORDER BY checked_at DESC LIMIT 1
    ) last ON true
    LEFT JOIN LATERAL (
      SELECT ROUND(100.0 * AVG(is_up::int), 2)::float AS uptime_24h FROM checks
      WHERE monitor_id = m.id AND checked_at > now() - interval '24 hours'
    ) stats ON true
    ORDER BY m.id`);
  res.json(rows);
});

monitorsRouter.post("/", async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: z.flattenError(parsed.error).fieldErrors });
    return;
  }
  const { name, type, target, interval_seconds } = parsed.data;
  const targetError = validateTarget(type, target);
  if (targetError) {
    res.status(400).json({ error: targetError });
    return;
  }
  const { rows } = await pool.query(
    `INSERT INTO monitors (name, type, target, interval_seconds) VALUES ($1, $2, $3, $4) RETURNING *`,
    [name, type, target, interval_seconds],
  );
  res.status(201).json(rows[0]);
});

monitorsRouter.get("/:id/checks", async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  // A time window (e.g. the last 60 minutes), not "the last N checks", so
  // graphs show real time. Capped at 24h and 5000 rows to keep responses small.
  const minutes = Math.min(Math.max(Number(req.query.minutes) || 60, 1), 1440);
  const { rows } = await pool.query(
    `SELECT is_up, response_time_ms, status_code, packet_loss, error, checked_at
     FROM checks
     WHERE monitor_id = $1 AND checked_at > now() - make_interval(mins => $2)
     ORDER BY checked_at DESC LIMIT 5000`,
    [id, minutes],
  );
  res.json(rows);
});

monitorsRouter.delete("/:id", async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const { rowCount } = await pool.query(`DELETE FROM monitors WHERE id = $1`, [id]);
  if (!rowCount) {
    res.status(404).json({ error: "Monitor not found" });
    return;
  }
  res.status(204).end();
});
