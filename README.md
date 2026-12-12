# Unified IT Infrastructure Monitoring & Network Observability Platform

A monitoring platform for small businesses: it watches websites, servers and network services,
measures response time, latency and packet loss, detects outages, and keeps an incident history.

Semester project for Systems & Network Administration.

## Status
- ✅ Backend API + checker (HTTP, ICMP ping, TCP port checks, incident tracking)
- ✅ Server agent (CPU, memory, disk, network, load, uptime) with offline detection
- ⏳ Dashboard, alerts, Docker, cloud deployment, CI/CD

## Run locally
Requires Node.js 22+ and PostgreSQL.

```bash
createdb sna_monitor
cd backend
cp .env.example .env
npm install
npm run migrate
npm run dev
```

API: http://localhost:4000/api/health

To report a machine's health, register it (`POST /api/servers` with a name), then:
```bash
cd agent
cp .env.example .env   # paste the token you received
npm install
npm start
```

See [NOTES.md](NOTES.md) for how everything works.
