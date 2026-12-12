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

-- An incident = one outage. Opened when a monitor goes down,
-- closed (resolved_at set) when it comes back up.
CREATE TABLE IF NOT EXISTS incidents (
  id          SERIAL PRIMARY KEY,
  monitor_id  INT NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  reason      TEXT,
  started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);
