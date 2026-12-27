import { createHash, randomBytes } from "crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "fs";
import path from "path";

/**
 * Spent-nonce store — replay protection that survives process restarts.
 *
 * Previously spent nonces lived in an in-memory Map in securityGate.ts, so
 * restarting the server (or hitting a second serverless instance) reset
 * replay protection: a token used before the restart could be replayed
 * after it, as long as it was still inside its 180s TTL.
 *
 * Contract for any adapter: `consume` must be ATOMIC check-and-set —
 * return true exactly once per nonce (first use), false on every replay,
 * and throw on store failure so the caller can fail closed. Entries only
 * need to live until the token's expiry; after that the token can never
 * validate again, so adapters should expire/prune them.
 *
 * Default adapter (below): a JSON file on local disk. Good for a single
 * host / single container with a writable volume — survives restarts and,
 * via a lock file, is safe across multiple processes on the same host.
 * It does NOT span machines or serverless instances with separate
 * filesystems (e.g. Vercel: point NONCE_STORE_PATH at /tmp/... for
 * best-effort per-instance persistence, but that is not a guarantee).
 *
 * For serverless / multi-instance deploys, implement this interface over
 * a shared store — no other code changes needed, swap getNonceStore():
 *   - Redis/Upstash:  SET nonce:<hash> 1 NX PX <expiry-now>  -> true iff OK
 *   - Postgres/SQLite: INSERT INTO spent_nonces(nonce_hash, expiry)
 *                      VALUES ($1,$2) ON CONFLICT DO NOTHING -> true iff 1 row
 * Either gives the same atomic check-and-consume semantics across
 * instances. (Not bundled: no new paid infra / dependencies for the demo.)
 */
export interface NonceStore {
  /**
   * Atomically record `nonce` as spent until `expiryMs` (epoch ms).
   * Resolves true if this call consumed it (first use), false if it was
   * already spent (replay). Rejects/throws on store failure.
   */
  consume(nonce: string, expiryMs: number): Promise<boolean>;
}

// Store only a hash of the nonce: the file then contains nothing usable
// even if it leaks (spent nonces are worthless anyway, defence in depth).
function nonceKey(nonce: string): string {
  return createHash("sha256").update(nonce).digest("hex");
}

const LOCK_TIMEOUT_MS = 2_000;
const LOCK_STALE_MS = 10_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class FileNonceStore implements NonceStore {
  private readonly filePath: string;
  private readonly lockPath: string;

  constructor(filePath: string) {
    this.filePath = path.resolve(filePath);
    this.lockPath = `${this.filePath}.lock`;
  }

  private readEntries(): Record<string, number> {
    if (!existsSync(this.filePath)) return {};
    const raw = readFileSync(this.filePath, "utf8");
    if (!raw.trim()) return {};
    const parsed: unknown = JSON.parse(raw); // throws on corruption -> fail closed
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("nonce store file is corrupt (not an object)");
    }
    const entries: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "number" && Number.isFinite(value)) entries[key] = value;
    }
    return entries;
  }

  private writeEntries(entries: Record<string, number>): void {
    // Atomic replace: write a unique temp file in the same directory,
    // fsync, then rename over the store — a crash mid-write can never
    // leave a torn/half-written store behind.
    const tmpPath = `${this.filePath}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
    const fd = openSync(tmpPath, "w", 0o600);
    try {
      writeFileSync(fd, JSON.stringify(entries));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmpPath, this.filePath);
  }

  private async acquireLock(): Promise<void> {
    mkdirSync(path.dirname(this.filePath), { recursive: true });
    const deadline = Date.now() + LOCK_TIMEOUT_MS;
    for (;;) {
      try {
        const fd = openSync(this.lockPath, "wx", 0o600);
        closeSync(fd);
        return;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
        // Steal a stale lock (holder crashed) rather than wedging forever.
        try {
          if (Date.now() - statSync(this.lockPath).mtimeMs > LOCK_STALE_MS) {
            unlinkSync(this.lockPath);
            continue;
          }
        } catch {
          continue; // lock vanished; retry immediately
        }
        if (Date.now() >= deadline) {
          throw new Error("nonce store lock timeout");
        }
        await sleep(10);
      }
    }
  }

  private releaseLock(): void {
    try {
      unlinkSync(this.lockPath);
    } catch {
      // Already gone (stolen as stale / removed) — nothing to do.
    }
  }

  async consume(nonce: string, expiryMs: number): Promise<boolean> {
    await this.acquireLock();
    try {
      // Re-read under the lock every time: another process on this host
      // may have consumed nonces since our last call.
      const entries = this.readEntries();
      const now = Date.now();
      let pruned = false;
      for (const [key, expiry] of Object.entries(entries)) {
        if (expiry <= now) {
          delete entries[key];
          pruned = true;
        }
      }
      const key = nonceKey(nonce);
      if (key in entries) {
        if (pruned) this.writeEntries(entries);
        return false; // replay
      }
      entries[key] = expiryMs;
      this.writeEntries(entries);
      return true;
    } finally {
      this.releaseLock();
    }
  }
}

/**
 * Dev-only fallback if the file store is unwritable outside production:
 * keeps the local demo running (with a loud warning) instead of 500ing.
 * Never used in production — there, a store failure fails closed, because
 * authorising spend without replay protection is worse than refusing:
 * tokens live <=180s, so the user can simply mint a fresh one.
 */
class InMemoryNonceStore implements NonceStore {
  private readonly spent = new Map<string, number>();
  async consume(nonce: string, expiryMs: number): Promise<boolean> {
    const now = Date.now();
    for (const [key, expiry] of this.spent) {
      if (expiry <= now) this.spent.delete(key);
    }
    const key = nonceKey(nonce);
    if (this.spent.has(key)) return false;
    this.spent.set(key, expiryMs);
    return true;
  }
}

class ResilientNonceStore implements NonceStore {
  private readonly fallback = new InMemoryNonceStore();
  private warned = false;
  constructor(private readonly primary: NonceStore) {}

  async consume(nonce: string, expiryMs: number): Promise<boolean> {
    try {
      return await this.primary.consume(nonce, expiryMs);
    } catch (err) {
      if (process.env.NODE_ENV === "production") throw err; // fail closed
      if (!this.warned) {
        this.warned = true;
        console.warn(
          "[nonceStore] file store unavailable, falling back to in-memory " +
            "(replay protection will not survive restart; dev only):",
          err instanceof Error ? err.message : err
        );
      }
      return this.fallback.consume(nonce, expiryMs);
    }
  }
}

let cached: NonceStore | null = null;

/**
 * Path: NONCE_STORE_PATH env, else `.data/spent-nonces.json` under the
 * working directory (gitignored). On read-only/serverless filesystems set
 * NONCE_STORE_PATH to a writable path (e.g. /tmp/spent-nonces.json) or
 * swap in a Redis/DB adapter per the interface docs above — in
 * production an unwritable store fails closed rather than silently
 * dropping replay protection.
 */
export function getNonceStore(): NonceStore {
  if (!cached) {
    const configured = process.env.NONCE_STORE_PATH;
    const filePath = configured
      ? path.resolve(configured)
      : path.join(process.cwd(), ".data", "spent-nonces.json");
    cached = new ResilientNonceStore(new FileNonceStore(filePath));
  }
  return cached;
}
