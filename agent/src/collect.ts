// Reads this machine's health. The `systeminformation` library does the
// hard part: on Linux it reads files like /proc/stat (CPU), /proc/meminfo
// (RAM) and /proc/net/dev (network), the same sources `top`, `free` and
// `ifconfig` use. On macOS and Windows it uses their own system tools.

import os from "node:os";
import * as si from "systeminformation";

// CPU % and network speed are RATES ("how much since last time"), so the
// very first reading has nothing to compare to. Call this once at startup.
export async function warmUp() {
  await Promise.all([si.currentLoad(), si.networkStats()]);
}

export async function collectMetrics() {
  const [load, mem, disks, net, osInfo, cpu] = await Promise.all([
    si.currentLoad(), // CPU busy % since the previous call
    si.mem(),         // memory in bytes
    si.fsSize(),      // every mounted disk/partition
    si.networkStats(),// bytes per second on the main network interface
    si.osInfo(),
    si.cpu(),
  ]);

  const disk = pickMainDisk(disks);
  const iface = net[0];

  return {
    hostname: os.hostname(),
    os: `${osInfo.distro} ${osInfo.release}`.trim(),
    cpu_cores: cpu.cores,
    cpu_percent: round(load.currentLoad),
    // "active" = memory really used by programs. "used" would also count
    // the file cache, which the OS gives back the moment a program needs it.
    memory_used_bytes: mem.active,
    memory_total_bytes: mem.total,
    disk_used_bytes: disk?.used ?? 0,
    disk_total_bytes: disk?.size ?? 0,
    net_rx_bytes_per_sec: validRate(iface?.rx_sec),
    net_tx_bytes_per_sec: validRate(iface?.tx_sec),
    // Load average: how many processes were waiting for the CPU, averaged
    // over 1 minute. Load 4 on a 4-core machine = fully busy. (0 on Windows.)
    load_1m: round(os.loadavg()[0]),
    uptime_seconds: Math.round(os.uptime()),
  };
}

// The type of one disk entry, taken from what si.fsSize() returns.
type Disk = Awaited<ReturnType<typeof si.fsSize>>[number];

// A server has many mounts (/, /boot, /dev/shm...). We report the main one:
// "/" on Linux. On macOS "/" is a small read-only system volume and the real
// data lives on /System/Volumes/Data, so prefer that if it exists.
function pickMainDisk(disks: Disk[]) {
  return (
    disks.find((d) => d.mount === "/System/Volumes/Data") ??
    disks.find((d) => d.mount === "/") ??
    disks[0]
  );
}

function validRate(value: number | null | undefined): number | null {
  return typeof value === "number" && value >= 0 ? Math.round(value) : null;
}

function round(n: number) {
  return Math.round(n * 10) / 10;
}
