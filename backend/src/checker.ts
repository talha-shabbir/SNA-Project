// The checker is the "engine": a loop that runs forever in the background.
// Every few seconds it asks the database "which monitors are due?",
// checks them all in parallel, saves the results, and opens/closes incidents.

import { pool } from "./db";
import { checkHttp, checkPing, checkTcp, type CheckResult } from "./checks";
import { openIncident, resolveIncident } from "./incidents";

type Monitor = {
  id: number;
  name: string;
  type: "http" | "ping" | "tcp";
  target: string;
  status: "pending" | "up" | "down";
};

const TICK_MS = 5_000; // how often we look for due monitors

export function runCheck(monitor: Pick<Monitor, "type" | "target">): Promise<CheckResult> {
  switch (monitor.type) {
    case "http":
      return checkHttp(monitor.target);
    case "ping":
      return checkPing(monitor.target);
    case "tcp": {
      const i = monitor.target.lastIndexOf(":");
      return checkTcp(monitor.target.slice(0, i), Number(monitor.target.slice(i + 1)));
    }
  }
}

async function processMonitor(m: Monitor) {
  const result = await runCheck(m);

  await pool.query(
    `INSERT INTO checks (monitor_id, is_up, response_time_ms, status_code, packet_loss, error)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [m.id, result.isUp, result.responseTimeMs, result.statusCode ?? null, result.packetLoss ?? null, result.error ?? null],
  );

  const newStatus = result.isUp ? "up" : "down";
  await pool.query(`UPDATE monitors SET status = $1 WHERE id = $2`, [newStatus, m.id]);

  // Only act when the status CHANGES (up -> down or down -> up).
  const subject = { kind: "monitor", id: m.id, name: m.name } as const;
  if (newStatus === "down" && m.status !== "down") {
    await openIncident(subject, result.error ?? "Check failed");
  } else if (newStatus === "up" && m.status === "down") {
    await resolveIncident(subject);
  }
}

async function checkDueMonitors() {
  // "Claim" every due monitor in ONE atomic query: mark it as checked now and
  // return it. Because we update last_checked_at immediately, a slow check
  // can't be picked up a second time by the next tick.
  const { rows } = await pool.query<Monitor>(
    `UPDATE monitors SET last_checked_at = now()
     WHERE last_checked_at IS NULL
        OR last_checked_at <= now() - make_interval(secs => interval_seconds)
     RETURNING id, name, type, target, status`,
  );

  // Check all due monitors at the same time. allSettled = one failure
  // doesn't stop the others.
  const results = await Promise.allSettled(rows.map(processMonitor));
  for (const r of results) {
    if (r.status === "rejected") console.error("Check failed to save:", r.reason);
  }
}

// Servers are the opposite of monitors: we don't check them, they report to
// us. So "down" means "we haven't heard from it for a while". This is
// called a heartbeat: each report is a heartbeat, and no heartbeat = trouble.
const OFFLINE_AFTER_SECONDS = 60; // agent reports every 15s, so 4 missed reports

async function checkServerHeartbeats() {
  const { rows } = await pool.query<{ id: number; name: string; last_seen_at: Date }>(
    `UPDATE servers SET status = 'offline'
     WHERE status = 'online' AND last_seen_at < now() - make_interval(secs => $1)
     RETURNING id, name, last_seen_at`,
    [OFFLINE_AFTER_SECONDS],
  );
  for (const s of rows) {
    // The outage began at the last report, not now (when we noticed).
    await openIncident(
      { kind: "server", id: s.id, name: s.name },
      `Agent stopped reporting (no data for ${OFFLINE_AFTER_SECONDS}s)`,
      s.last_seen_at,
    );
  }
}

async function tick() {
  await Promise.all([checkDueMonitors(), checkServerHeartbeats()]);
}

export function startChecker() {
  console.log(`Checker started (looking for due monitors every ${TICK_MS / 1000}s)`);
  const loop = async () => {
    try {
      await tick();
    } catch (err) {
      console.error("Checker tick failed:", err);
    }
    setTimeout(loop, TICK_MS); // schedule the next run only after this one finished
  };
  loop();
}
