// Form to start an investigation into a past outage, in two steps:
//   1. Type the service's hostname. The backend looks up its IP (DNS), the
//      network that owns it (AS number) and existing RIPE Atlas measurements.
//   2. Pick the measurements, enter when the outage happened, and save.
import { useState, type FormEvent } from "react";
import { api, type AtlasMeasurement, type Discovery } from "../api";
import { Button, Card } from "./ui";

const inputClass =
  "w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm focus:border-slate-500 focus:outline-none";

export function NewInvestigationForm({ onCreated, onCancel }: { onCreated: (id: number) => void; onCancel: () => void }) {
  const [host, setHost] = useState("");
  const [discovery, setDiscovery] = useState<Discovery | null>(null);
  const [searching, setSearching] = useState(false);

  const [title, setTitle] = useState("");
  const [pingId, setPingId] = useState("");
  const [traceId, setTraceId] = useState("");
  const [start, setStart] = useState(""); // "2026-12-14T09:15" in the browser's local time
  const [end, setEnd] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function discover(e: FormEvent) {
    e.preventDefault();
    setSearching(true);
    setError(null);
    setDiscovery(null);
    // People paste URLs; we only need the hostname.
    const clean = host.trim().replace(/^https?:\/\//i, "").split("/")[0];
    try {
      const found = await api.discover(clean);
      setDiscovery(found);
      setHost(clean);
      setPingId(found.ping[0] ? String(found.ping[0].id) : "");
      setTraceId(found.traceroute[0] ? String(found.traceroute[0].id) : "");
      if (!title) setTitle(`${found.keyword[0].toUpperCase()}${found.keyword.slice(1)} outage`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSearching(false);
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!discovery) return;
    setSaving(true);
    setError(null);
    try {
      const created = await api.createInvestigation({
        title,
        target: discovery.host,
        asn: discovery.asn,
        ping_msm_id: pingId ? Number(pingId) : null,
        traceroute_msm_id: traceId ? Number(traceId) : null,
        // datetime-local gives local time without a zone; Date() reads it as
        // local time and toISOString() converts it to UTC for the API.
        outage_start: new Date(start).toISOString(),
        outage_end: new Date(end).toISOString(),
        notes: notes.trim() || null,
      });
      onCreated(created.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="mb-4 p-4">
      <form onSubmit={discover} className="flex flex-wrap items-end gap-3">
        <label className="min-w-64 flex-1 text-sm">
          <span className="mb-1 block font-medium">Service</span>
          <input
            className={inputClass}
            value={host}
            onChange={(e) => setHost(e.target.value)}
            placeholder="web.whatsapp.com"
            required
          />
        </label>
        <Button type="submit" variant={discovery ? "secondary" : "primary"} disabled={searching}>
          {searching ? "Looking up…" : "Find network & measurements"}
        </Button>
        {!discovery && (
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </form>

      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

      {discovery && (
        <form onSubmit={save} className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
          <div className="rounded-lg bg-slate-50 p-3 text-sm sm:col-span-2">
            <div>
              <span className="text-slate-500">DNS:</span> {discovery.host} → <span className="font-mono">{discovery.ip}</span>
            </div>
            <div>
              <span className="text-slate-500">Network:</span>{" "}
              {discovery.asn ? (
                <>
                  AS{discovery.asn} · {discovery.holder} · prefix <span className="font-mono">{discovery.prefix}</span>
                </>
              ) : (
                "not found"
              )}
            </div>
          </div>

          <MeasurementSelect label="Ping measurement (RIPE Atlas)" options={discovery.ping} value={pingId} onChange={setPingId} />
          <MeasurementSelect
            label="Traceroute measurement (RIPE Atlas)"
            options={discovery.traceroute}
            value={traceId}
            onChange={setTraceId}
          />

          <label className="text-sm sm:col-span-2">
            <span className="mb-1 block font-medium">Title</span>
            <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} required />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium">Outage started (your local time)</span>
            <input type="datetime-local" className={inputClass} value={start} onChange={(e) => setStart(e.target.value)} required />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium">Outage ended (your local time)</span>
            <input type="datetime-local" className={inputClass} value={end} onChange={(e) => setEnd(e.target.value)} required />
          </label>
          <label className="text-sm sm:col-span-2">
            <span className="mb-1 block font-medium">Source of the outage times</span>
            <textarea
              className={inputClass}
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. news reports, the company's status page, Downdetector"
            />
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" disabled={saving}>
              {saving ? "Investigating…" : "Investigate"}
            </Button>
            <Button type="button" variant="secondary" onClick={onCancel}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

function MeasurementSelect({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: AtlasMeasurement[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="text-sm">
      <span className="mb-1 block font-medium">{label}</span>
      <select className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{options.length ? "Don't use" : "None found for this service"}</option>
        {options.map((m) => (
          <option key={m.id} value={m.id}>
            #{m.id} → {m.target} ({m.participant_count ?? "?"} probes)
          </option>
        ))}
      </select>
    </label>
  );
}
