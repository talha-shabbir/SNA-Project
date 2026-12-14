// Investigations: looking back at outages that already happened, using
// global internet measurements (RIPE Atlas, RIPEstat) instead of our own
// monitors. Useful for outages we weren't watching, like a big public service.
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../api";
import { usePolling } from "../hooks/usePolling";
import { formatDateTime, formatDuration } from "../format";
import { NewInvestigationForm } from "../components/NewInvestigationForm";
import { Button, Card, ErrorBanner, SectionHeader } from "../components/ui";

export function Investigations() {
  const investigations = usePolling(api.investigations, 30000);
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();

  const list = investigations.data ?? [];

  return (
    <div>
      <ErrorBanner message={investigations.error} />
      <h1 className="text-2xl font-semibold">Investigations</h1>
      <p className="mt-1 mb-6 max-w-3xl text-sm text-slate-600">
        Look back at an outage that already happened, even one we weren't monitoring. We pull measurements from
        thousands of RIPE Atlas probes around the world and the internet's routing data (BGP) for that time, then check
        layer by layer what was working and what wasn't.
      </p>

      <SectionHeader
        title="Past outages"
        action={!adding && <Button onClick={() => setAdding(true)}>+ New investigation</Button>}
      />
      {adding && (
        <NewInvestigationForm onCreated={(id) => navigate(`/investigations/${id}`)} onCancel={() => setAdding(false)} />
      )}

      {list.length === 0 ? (
        <Card className="p-6 text-center text-sm text-slate-500">
          {investigations.loading ? "Loading…" : "No investigations yet."}
        </Card>
      ) : (
        <Card className="divide-y divide-slate-100">
          {list.map((inv) => {
            const seconds = (new Date(inv.outage_end).getTime() - new Date(inv.outage_start).getTime()) / 1000;
            return (
              <Link
                key={inv.id}
                to={`/investigations/${inv.id}`}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-slate-50"
              >
                <div>
                  <div className="font-medium">{inv.title}</div>
                  <div className="text-xs text-slate-500">
                    {inv.target}
                    {inv.asn ? ` · AS${inv.asn}` : ""}
                  </div>
                </div>
                <div className="text-right text-sm text-slate-600">
                  <div>{formatDateTime(inv.outage_start)}</div>
                  <div className="text-xs text-slate-500">lasted {formatDuration(seconds)}</div>
                </div>
              </Link>
            );
          })}
        </Card>
      )}
    </div>
  );
}
