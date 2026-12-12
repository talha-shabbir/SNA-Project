// Agent tokens: like a password that a machine uses instead of a person.
import { createHash, randomBytes } from "node:crypto";

// 24 random bytes = 192 bits of randomness: impossible to guess.
// The "agt_" prefix makes the token easy to recognize (e.g. if it leaks in a log).
export function generateToken(): string {
  return "agt_" + randomBytes(24).toString("hex");
}

// We store only the hash. When an agent reports, we hash the token it sent
// and look for a server with that hash.
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
