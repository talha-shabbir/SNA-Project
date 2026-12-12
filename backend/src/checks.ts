// The three kinds of checks. Each one answers: "is it up, and how fast?"
//
//   http -> like `curl https://site.com`   (is the website answering?)
//   ping -> like `ping 8.8.8.8`            (is the host reachable? latency? packet loss?)
//   tcp  -> like `nc -z host 5432`         (is this port/service accepting connections?)

import { execFile } from "node:child_process";
import net from "node:net";

export type CheckResult = {
  isUp: boolean;
  responseTimeMs: number | null;
  statusCode?: number | null;
  packetLoss?: number | null;
  error?: string | null;
};

const TIMEOUT_MS = 10_000; // give up after 10 seconds

// ---------- HTTP ----------
export async function checkHttp(url: string): Promise<CheckResult> {
  const start = performance.now();
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "User-Agent": "SNA-Monitor/1.0 (uptime check)" },
    });
    const responseTimeMs = Math.round(performance.now() - start);
    await res.body?.cancel(); // we only need the status, not the page itself

    // 1xx-3xx = fine. 4xx/5xx = the site answered, but with an error.
    const isUp = res.status < 400;
    return {
      isUp,
      responseTimeMs,
      statusCode: res.status,
      error: isUp ? null : `HTTP ${res.status} ${res.statusText}`,
    };
  } catch (err) {
    return { isUp: false, responseTimeMs: null, statusCode: null, error: describeError(err) };
  }
}

// ---------- PING (ICMP) ----------
// We run the operating system's own `ping` program and read its summary line.
// execFile (not exec) passes arguments directly, with no shell, so a malicious
// target like "8.8.8.8; rm -rf /" can't run extra commands.
export function checkPing(host: string): Promise<CheckResult> {
  return new Promise((resolve) => {
    execFile("ping", ["-c", "4", host], { timeout: TIMEOUT_MS }, (err, stdout) => {
      // Linux: "4 packets transmitted, 4 received, 0% packet loss"
      // macOS: "4 packets transmitted, 4 packets received, 0.0% packet loss"
      const lossMatch = stdout.match(/([\d.]+)% packet loss/);
      // Linux: "rtt min/avg/max/mdev = 9.1/10.2/11.5/0.8 ms"
      // macOS: "round-trip min/avg/max/stddev = 9.1/10.2/11.5/0.8 ms"
      const rttMatch = stdout.match(/= [\d.]+\/([\d.]+)\//);

      const packetLoss = lossMatch ? parseFloat(lossMatch[1]) : 100;
      const isUp = packetLoss < 100;
      let error: string | null = null;
      if (!isUp) error = err?.killed ? "Ping timed out" : "Host unreachable (100% packet loss)";

      resolve({
        isUp,
        responseTimeMs: rttMatch ? Math.round(parseFloat(rttMatch[1])) : null,
        packetLoss,
        error,
      });
    });
  });
}

// ---------- TCP port ----------
// Try to open a TCP connection (the 3-way handshake). If it connects, the
// service is listening. We close it right away; we don't send any data.
export function checkTcp(host: string, port: number): Promise<CheckResult> {
  return new Promise((resolve) => {
    const start = performance.now();
    const socket = net.createConnection({ host, port });
    socket.setTimeout(TIMEOUT_MS);

    const finish = (result: CheckResult) => {
      socket.destroy();
      resolve(result);
    };
    socket.once("connect", () =>
      finish({ isUp: true, responseTimeMs: Math.round(performance.now() - start) }),
    );
    socket.once("timeout", () =>
      finish({ isUp: false, responseTimeMs: null, error: "Connection timed out" }),
    );
    socket.once("error", (err) => finish({ isUp: false, responseTimeMs: null, error: describeError(err) }));
  });
}

// Turn low-level error codes into words a human understands.
function describeError(err: unknown): string {
  const e = err as { name?: string; code?: string; cause?: { code?: string }; message?: string };
  if (e.name === "TimeoutError") return `Timed out after ${TIMEOUT_MS / 1000}s`;
  const code = e.code ?? e.cause?.code;
  switch (code) {
    case "ENOTFOUND":
      return "DNS lookup failed (domain not found)";
    case "ECONNREFUSED":
      return "Connection refused (nothing listening on that port)";
    case "ECONNRESET":
      return "Connection reset by the server";
    case "EHOSTUNREACH":
      return "Host unreachable";
    case "CERT_HAS_EXPIRED":
      return "SSL certificate has expired";
    default:
      return code ?? e.message ?? "Unknown error";
  }
}
