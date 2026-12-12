// The agent: every few seconds, measure this machine and send the numbers
// to the platform. It only makes OUTGOING requests, so the server it runs on
// needs no open ports and no firewall changes. That's why monitoring tools
// usually use agents that "push" instead of the platform "pulling".

import { collectMetrics, warmUp } from "./collect";

const API_URL = (process.env.API_URL ?? "http://localhost:4000").replace(/\/$/, "");
const TOKEN = process.env.AGENT_TOKEN;
const INTERVAL_MS = Number(process.env.INTERVAL_SECONDS ?? 15) * 1000;

if (!TOKEN) {
  console.error("AGENT_TOKEN is not set. Register a server in the platform to get one.");
  process.exit(1);
}

async function report() {
  const metrics = await collectMetrics();
  const res = await fetch(`${API_URL}/api/agent/report`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify(metrics),
    signal: AbortSignal.timeout(10_000),
  });

  if (res.status === 401) {
    console.error("The platform rejected our token. Was this server deleted? Check AGENT_TOKEN.");
  } else if (!res.ok) {
    console.error(`Report failed: HTTP ${res.status} ${await res.text()}`);
  } else {
    const memPct = (100 * metrics.memory_used_bytes) / metrics.memory_total_bytes;
    const diskPct = (100 * metrics.disk_used_bytes) / (metrics.disk_total_bytes || 1);
    console.log(
      `Reported: CPU ${metrics.cpu_percent}% | RAM ${memPct.toFixed(1)}% | Disk ${diskPct.toFixed(1)}%`,
    );
  }
}

async function loop() {
  try {
    await report();
  } catch (err) {
    // Platform unreachable (network down, platform restarting...). Don't
    // crash: just try again next time. The platform will notice the gap.
    console.error("Could not reach the platform:", (err as Error).message);
  }
  setTimeout(loop, INTERVAL_MS);
}

// Exit cleanly when stopped (Ctrl+C, or `docker stop` which sends SIGTERM).
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    console.log("Agent stopping.");
    process.exit(0);
  });
}

console.log(`Agent started. Reporting to ${API_URL} every ${INTERVAL_MS / 1000}s`);
await warmUp();
loop();
