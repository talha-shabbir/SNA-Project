// One shared connection pool to PostgreSQL.
// A pool keeps a few connections open and reuses them, instead of
// opening a new connection (slow) for every query.
import pg from "pg";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is not set. Copy .env.example to .env");
}

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
