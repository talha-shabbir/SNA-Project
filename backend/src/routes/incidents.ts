// GET /api/incidents  -> outage history, newest first.
import { Router } from "express";
import { pool } from "../db";

export const incidentsRouter = Router();

incidentsRouter.get("/", async (_req, res) => {
  const { rows } = await pool.query(`
    SELECT i.id,
           CASE WHEN i.monitor_id IS NOT NULL THEN 'monitor' ELSE 'server' END AS kind,
           i.monitor_id, i.server_id,
           COALESCE(m.name, s.name) AS name,
           i.reason, i.started_at, i.resolved_at,
           -- how long the outage lasted (or has lasted so far), in seconds
           EXTRACT(EPOCH FROM (COALESCE(i.resolved_at, now()) - i.started_at))::int AS duration_seconds
    FROM incidents i
    LEFT JOIN monitors m ON m.id = i.monitor_id
    LEFT JOIN servers s ON s.id = i.server_id
    ORDER BY i.started_at DESC
    LIMIT 50`);
  res.json(rows);
});
