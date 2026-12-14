-- Database schema for the monitoring platform.
-- Run with: npm run migrate   (safe to run many times: IF NOT EXISTS)

-- A "monitor" is one thing we watch: a website, a host we ping, or a TCP port.
CREATE TABLE IF NOT EXISTS monitors (
  id               SERIAL PRIMARY KEY,
  name             TEXT NOT NULL,
  type             TEXT NOT NULL CHECK (type IN ('http', 'ping', 'tcp')),
  -- http: full URL (https://example.com)
  -- ping: hostname or IP (8.8.8.8)
  -- tcp:  host:port (db.example.com:5432)
  target           TEXT NOT NULL,
  interval_seconds INT  NOT NULL DEFAULT 60 CHECK (interval_seconds BETWEEN 10 AND 3600),
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'up', 'down')),
  last_checked_at  TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Every single check result. This is our time-series data:
-- it grows forever, so it gets an index on (monitor, time).
CREATE TABLE IF NOT EXISTS checks (
  id               BIGSERIAL PRIMARY KEY,
  monitor_id       INT NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  is_up            BOOLEAN NOT NULL,
  response_time_ms INT,        -- HTTP: time to response, TCP: time to connect, ping: average round trip
  status_code      INT,        -- HTTP only (200, 404, 500...)
  packet_loss      REAL,       -- ping only, percent 0-100
  error            TEXT,       -- why it failed, in plain words
  checked_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS checks_monitor_time_idx ON checks (monitor_id, checked_at DESC);

-- A "server" is a machine running our agent. The agent pushes its
-- health to us; we never connect to the server ourselves.
CREATE TABLE IF NOT EXISTS servers (
  id           SERIAL PRIMARY KEY,
  name         TEXT NOT NULL,
  -- The agent proves who it is with a secret token. We store only a
  -- SHA-256 hash of it, so a leaked database doesn't leak working tokens.
  token_hash   TEXT NOT NULL UNIQUE,
  hostname     TEXT,         -- filled in by the agent's first report
  os           TEXT,
  cpu_cores    INT,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'online', 'offline')),
  last_seen_at TIMESTAMPTZ,  -- time of the latest report ("heartbeat")
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per agent report (every ~15s). Time-series, like `checks`.
-- We store raw bytes, not percentages: percentages can always be
-- calculated from bytes, but not the other way around.
CREATE TABLE IF NOT EXISTS server_metrics (
  id                   BIGSERIAL PRIMARY KEY,
  server_id            INT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  cpu_percent          REAL NOT NULL,
  memory_used_bytes    BIGINT NOT NULL,
  memory_total_bytes   BIGINT NOT NULL,
  disk_used_bytes      BIGINT NOT NULL,
  disk_total_bytes     BIGINT NOT NULL,
  net_rx_bytes_per_sec REAL,   -- download speed right now
  net_tx_bytes_per_sec REAL,   -- upload speed right now
  load_1m              REAL,   -- Linux load average (1 minute)
  uptime_seconds       BIGINT, -- time since the server booted
  recorded_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS server_metrics_server_time_idx ON server_metrics (server_id, recorded_at DESC);

-- An incident = one outage. Opened when a monitor goes down (or a server
-- stops reporting), closed (resolved_at set) when it comes back.
-- Exactly one of monitor_id / server_id is set.
CREATE TABLE IF NOT EXISTS incidents (
  id          SERIAL PRIMARY KEY,
  monitor_id  INT REFERENCES monitors(id) ON DELETE CASCADE,
  server_id   INT REFERENCES servers(id) ON DELETE CASCADE,
  reason      TEXT,
  started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);
-- Databases created before servers existed have the old incidents table:
-- upgrade it in place (both statements are safe to run repeatedly).
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS server_id INT REFERENCES servers(id) ON DELETE CASCADE;
ALTER TABLE incidents ALTER COLUMN monitor_id DROP NOT NULL;

-- An investigation = a look back at an outage that already happened (often
-- one we weren't monitoring, like a big public service going down). We store
-- only what to look at; the evidence itself is fetched from RIPE's public
-- measurement data each time the investigation is opened.
CREATE TABLE IF NOT EXISTS investigations (
  id                SERIAL PRIMARY KEY,
  title             TEXT NOT NULL,
  target            TEXT NOT NULL,   -- the service's hostname, e.g. web.whatsapp.com
  asn               INT,             -- the company's network (AS number), for BGP data
  ping_msm_id       INT,             -- RIPE Atlas ping measurement id
  traceroute_msm_id INT,             -- RIPE Atlas traceroute measurement id
  outage_start      TIMESTAMPTZ NOT NULL,  -- when users said it broke
  outage_end        TIMESTAMPTZ NOT NULL,  -- when it came back
  notes             TEXT,            -- where the outage times come from (news, status page...)
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (outage_end > outage_start)
);

-- What people and the company itself said during an outage, with sources:
-- status page updates, news reports, outage trackers. This is the evidence
-- for the application layer, which we can't measure from outside.
CREATE TABLE IF NOT EXISTS investigation_events (
  id               SERIAL PRIMARY KEY,
  investigation_id INT NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
  happened_at      TIMESTAMPTZ NOT NULL,
  source           TEXT NOT NULL,   -- e.g. "Meta status page", "PerthNow"
  description      TEXT NOT NULL,
  url              TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS investigation_events_inv_idx ON investigation_events (investigation_id, happened_at);
