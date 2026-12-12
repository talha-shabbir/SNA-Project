// The checker is the "engine": a loop that runs forever in the background.
// Every few seconds it asks the database "which monitors are due?",
// checks them all in parallel, saves the results, and opens/closes incidents.

import { pool } from "./db";
import { checkHttp, checkPing, checkTcp, type CheckResult } from "./checks";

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
  if (newStatus === "down" && m.status !== "down") {
    await pool.query(`INSERT INTO incidents (monitor_id, reason) VALUES ($1, $2)`, [m.id, result.error]);
    console.log(`🔴 DOWN: ${m.name} (${m.target}): ${result.error}`);
    // Step 4: send a Telegram/email alert here.
  } else if (newStatus === "up" && m.status === "down") {
    await pool.query(
      `UPDATE incidents SET resolved_at = now() WHERE monitor_id = $1 AND resolved_at IS NULL`,
      [m.id],
    );
    console.log(`🟢 RECOVERED: ${m.name} (${m.target})`);
    // Step 4: send a "recovered" alert here.
  }
}

async function tick() {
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
