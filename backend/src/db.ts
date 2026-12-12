// One shared connection pool to PostgreSQL.
// A pool keeps a few connections open and reuses them, instead of
// opening a new connection (slow) for every query.
import pg from "pg";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is not set. Copy .env.example to .env");
}

// Postgres BIGINT (type id 20) can hold numbers bigger than JavaScript can
// represent exactly, so `pg` returns them as strings by default. Our BIGINTs
// are byte counts and ids, far below that limit, so convert them to numbers.
pg.types.setTypeParser(20, (value) => Number(value));

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

// If the database restarts, connections sitting idle in the pool die and the
// pool emits an "error" event. In Node.js an unhandled "error" event crashes
// the whole process, so we log it instead. The pool replaces the dead
// connection automatically on the next query.
pool.on("error", (err) => {
  console.error("Lost an idle database connection:", err.message);
});
