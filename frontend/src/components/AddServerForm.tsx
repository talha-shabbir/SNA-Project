// Register a server. After registering, show the secret token and the
// command to start the agent. This is the ONLY time the token is visible,
// because the backend keeps only its hash.
import { useState, type FormEvent } from "react";
import { api } from "../api";
import { Button, Card } from "./ui";

export function AddServerForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const server = await api.createServer(name);
      setToken(server.token);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (token) {
    // The agent reaches the API at the same address as this dashboard.
    const command = `cd agent\nAPI_URL=${window.location.origin} AGENT_TOKEN=${token} npm start`;
    return (
      <Card className="mb-4 p-4">
        <p className="text-sm font-medium">Server registered. Start the agent on it with:</p>
        <pre className="mt-2 overflow-x-auto rounded-md bg-slate-900 p-3 text-xs text-slate-100">{command}</pre>
        <p className="mt-2 text-xs text-amber-700">
          Copy this now: the token is shown only once and can't be recovered.
        </p>
        <div className="mt-3 flex gap-2">
          <Button
            onClick={async () => {
              await navigator.clipboard.writeText(command);
              setCopied(true);
            }}
          >
            {copied ? "Copied" : "Copy command"}
          </Button>
          <Button variant="secondary" onClick={onDone}>
            Done
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <Card className="mb-4 p-4">
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <label className="min-w-60 flex-1 text-sm">
          <span className="mb-1 block font-medium">Server name</span>
          <input
            className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm focus:border-slate-500 focus:outline-none"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Web server 1"
            required
          />
        </label>
        <Button type="submit">Register server</Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        {error && <p className="w-full text-sm text-red-600">{error}</p>}
      </form>
    </Card>
  );
}
