// Creates the database tables by running schema.sql.
import { readFile } from "node:fs/promises";
import { pool } from "./db";

const sql = await readFile(new URL("./schema.sql", import.meta.url), "utf8");
await pool.query(sql);
console.log("Database schema is ready.");
await pool.end();
