# Unified IT Infrastructure Monitoring & Network Observability Platform

A monitoring platform for small businesses: it watches websites, servers and network services,
measures response time, latency and packet loss, detects outages, and keeps an incident history.

Semester project for Systems & Network Administration.

## Status
- ✅ Backend API + checker (HTTP, ICMP ping, TCP port checks, incident tracking)
- ✅ Server agent (CPU, memory, disk, network, load, uptime) with offline detection
- ✅ Web dashboard (live status, graphs, server health, incident history)
- ⏳ Alerts, Docker, cloud deployment, CI/CD

## Project layout
| Folder | What it is |
|---|---|
| `backend/` | REST API and the background checker (Node.js, TypeScript, Express, PostgreSQL) |
| `agent/` | Small program installed on each server to report its health |
| `frontend/` | Web dashboard (React, Vite, Tailwind, Recharts) |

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
