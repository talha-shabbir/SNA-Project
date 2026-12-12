// GET /api/incidents  -> outage history, newest first.
import { Router } from "express";
import { pool } from "../db";

export const incidentsRouter = Router();

incidentsRouter.get("/", async (_req, res) => {
  const { rows } = await pool.query(`
    SELECT i.id, i.monitor_id, m.name AS monitor_name, i.reason, i.started_at, i.resolved_at,
           -- how long the outage lasted (or has lasted so far), in seconds
           EXTRACT(EPOCH FROM (COALESCE(i.resolved_at, now()) - i.started_at))::int AS duration_seconds
    FROM incidents i
    JOIN monitors m ON m.id = i.monitor_id
    ORDER BY i.started_at DESC
    LIMIT 50`);
  res.json(rows);
});
