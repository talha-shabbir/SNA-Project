// Opening and closing incidents (outages), in ONE place.
// Both website monitors and servers use this, so in Step 4 we only need
// to add "send an alert" here, and it works for everything.

import { pool } from "./db";

export type Subject = {
  kind: "monitor" | "server";
  id: number;
  name: string;
};

// Which incidents column belongs to which kind. These are fixed strings
// written by us (never user input), so putting them into SQL is safe.
const COLUMN = { monitor: "monitor_id", server: "server_id" } as const;

export async function openIncident(subject: Subject, reason: string) {
  await pool.query(`INSERT INTO incidents (${COLUMN[subject.kind]}, reason) VALUES ($1, $2)`, [
    subject.id,
    reason,
  ]);
  console.log(`🔴 DOWN: ${subject.kind} "${subject.name}": ${reason}`);
  // Step 4: send a Telegram/email alert here.
}

export async function resolveIncident(subject: Subject) {
  await pool.query(
    `UPDATE incidents SET resolved_at = now()
     WHERE ${COLUMN[subject.kind]} = $1 AND resolved_at IS NULL`,
    [subject.id],
  );
  console.log(`🟢 RECOVERED: ${subject.kind} "${subject.name}"`);
  // Step 4: send a "recovered" alert here.
}
