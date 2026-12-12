// Form to start watching a website, host or port.
import { useState, type FormEvent } from "react";
import { api, type MonitorType } from "../api";
import { Button, Card } from "./ui";

const TYPES: { value: MonitorType; label: string; placeholder: string; help: string }[] = [
  { value: "http", label: "Website (HTTP)", placeholder: "https://example.com", help: "Is the website answering, and how fast?" },
  { value: "ping", label: "Host (Ping)", placeholder: "8.8.8.8 or example.com", help: "Is the host reachable? Latency and packet loss." },
  { value: "tcp", label: "Port (TCP)", placeholder: "example.com:443", help: "Is a service listening on this port?" },
];

const inputClass =
  "w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm focus:border-slate-500 focus:outline-none";

export function AddMonitorForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [type, setType] = useState<MonitorType>("http");
  const [target, setTarget] = useState("");
  const [intervalSeconds, setIntervalSeconds] = useState(60);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selected = TYPES.find((t) => t.value === type)!;

  async function submit(e: FormEvent) {
    e.preventDefault(); // stop the browser from reloading the page
    setSaving(true);
    setError(null);
    // People usually type "github.com", not "https://github.com".
    const cleanTarget =
      type === "http" && !/^https?:\/\//i.test(target.trim()) ? `https://${target.trim()}` : target.trim();
    try {
      await api.createMonitor({ name, type, target: cleanTarget, interval_seconds: intervalSeconds });
      onDone();
    } catch (err) {
      setError((err as Error).message); // e.g. "Not a valid URL" from the API
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="mb-4 p-4">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          <span className="mb-1 block font-medium">Name</span>
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Company website" required />
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium">What to check</span>
          <select className={inputClass} value={type} onChange={(e) => setType(e.target.value as MonitorType)}>
            {TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium">Target</span>
          <input className={inputClass} value={target} onChange={(e) => setTarget(e.target.value)} placeholder={selected.placeholder} required />
          <span className="mt-1 block text-xs text-slate-500">{selected.help}</span>
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium">Check every</span>
          <select className={inputClass} value={intervalSeconds} onChange={(e) => setIntervalSeconds(Number(e.target.value))}>
            <option value={30}>30 seconds</option>
            <option value={60}>1 minute</option>
            <option value={300}>5 minutes</option>
          </select>
        </label>
        {error && <p className="text-sm text-red-600 sm:col-span-2">{error}</p>}
        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit" disabled={saving}>
            {saving ? "Adding…" : "Add monitor"}
          </Button>
          <Button type="button" variant="secondary" onClick={onDone}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}
