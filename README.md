# Unified IT Infrastructure Monitoring & Network Observability Platform

A monitoring platform for small businesses: it watches websites, servers and network services,
measures response time, latency and packet loss, detects outages, and keeps an incident history.

Semester project for Systems & Network Administration.

## Status
- ✅ Backend API + checker (HTTP, ICMP ping, TCP port checks, incident tracking)
- ✅ Server agent (CPU, memory, disk, network, load, uptime) with offline detection
- ✅ Web dashboard (live status, graphs, server health, incident history)
- ✅ Outage investigations: look back at past outages of any service using public RIPE Atlas
  probes (ping, traceroute) and BGP routing data, and find which network layer failed
- ⏳ Alerts, Docker, cloud deployment, CI/CD

## Architecture
```mermaid
flowchart TB
    sites["Websites and hosts<br/>(HTTP, ping, TCP)"]
    servers["Servers running the agent<br/>(CPU, RAM, disk, network)"]
    ripe["RIPE Atlas and RIPEstat<br/>(global probes, BGP)"]

    subgraph backend["Backend: Node.js, Express, TypeScript"]
        checker["Checker<br/>runs due checks every 5s"]
        api["REST API"]
        investigator["Investigator<br/>layer-by-layer verdict"]
        db[("PostgreSQL")]
    end

    dashboard["Dashboard: React, Vite"]
    user(["Admin / user"])

    checker -- "checks (we pull)" --> sites
    servers -- "reports (agents push)" --> api
    investigator -- "fetches past measurements" --> ripe
    checker --> db
    api <--> db
    investigator --> db
    api --> dashboard
    dashboard --> user
```

## Project layout
| Folder | What it is |
|---|---|
| `backend/` | REST API and the background checker (Node.js, TypeScript, Express, PostgreSQL) |
| `agent/` | Small program installed on each server to report its health |
| `frontend/` | Web dashboard (React, Vite, Tailwind, Recharts) |

## Outage investigations
Our own monitors only see what happens while they are running. To explain an outage that already
happened (for example WhatsApp, Instagram and Facebook going down on 14 Dec 2026), the
**Investigations** page uses public internet measurement data from [RIPE NCC](https://www.ripe.net/):

- **RIPE Atlas** ping and traceroute results from probes around the world (layer 3: was the server
  reachable, was the network path intact?)
- **RIPEstat** BGP data for the company's network (routing: were its routes withdrawn from the
  internet?)

Type a hostname and the backend finds its IP (DNS), its network (AS number) and matching Atlas
measurements. Enter when users reported the outage, and the page compares "during" with "before"
for every layer and says which one failed. For the 14 Dec outage, every network layer was healthy,
which points to a failure inside Meta's own applications (layer 7).

## Run locally
Requires Node.js 22+ and PostgreSQL.

**1. Backend** (API on http://localhost:4000)
```bash
createdb sna_monitor
cd backend
cp .env.example .env
npm install
npm run migrate
npm run dev
```

**2. Dashboard** (in a second terminal, open http://localhost:5173)
```bash
cd frontend
npm install
npm run dev
```

**3. Agent** (optional, to monitor a machine). Click **+ Add server** in the dashboard, then run the
command it shows on that machine:
```bash
cd agent
npm install
API_URL=http://localhost:5173 AGENT_TOKEN=<your token> npm start
```
