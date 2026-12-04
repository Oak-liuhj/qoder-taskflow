import { mkdir, readFile, open, rename, unlink, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';

const STALE_BREAKER_MS = 5000;
// A writer holds the lock for one short operation and refreshes its mtime
// while it does. A lock left untouched for longer than the lease belongs to no
// live writer, even if its PID has since been reused by an unrelated process.
const LOCK_LEASE_MS = 15000;
export const emptyState = () => ({ schema: 1, revision: 0, plans: {}, sessions: {}, outbox: [] });

/**
 * Lock content is JSON {pid, host, token}. Versions up to 0.1.0 wrote a bare
 * PID; both are understood. An empty lock is one whose owner has not written
 * its content yet, or crashed before it could.
 */
export function parseLock(text) {
  const raw = text.trim();
  if (!raw) return { empty: true };
  if (/^\d+$/.test(raw)) { const pid = Number(raw); return Number.isSafeInteger(pid) && pid > 0 ? { pid, host: null } : null; }
  try {
    const lock = JSON.parse(raw);
    return Number.isSafeInteger(lock?.pid) && lock.pid > 0 && typeof lock.host === 'string' ? { pid: lock.pid, host: lock.host } : null;
  } catch { return null; }
}
const processAlive = pid => { try { process.kill(pid, 0); return true; } catch (e) { if (e.code === 'ESRCH') return false; if (e.code === 'EPERM') return true; throw e; } };

/** Single writer, fsync before rename, publish only after durable commit. */
export class FileStore {
  constructor(directory, { leaseMs = LOCK_LEASE_MS } = {}) { this.directory = directory; this.path = join(directory, 'taskflow.json'); this.tail = Promise.resolve(); this.state = emptyState(); this.leaseMs = leaseMs; }
  async init() {
    await mkdir(this.directory, { recursive: true });
    this.lockPath = join(this.directory, 'writer.lock');
    try { this.lock = await open(this.lockPath, 'wx'); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const text = await readFile(this.lockPath, 'utf8'), age = Date.now() - (await stat(this.lockPath)).mtimeMs, lock = parseLock(text);
      if (!lock) throw new Error('Taskflow writer lock is invalid; inspect it before recovery');
      // A PID only identifies a process on this host. Past the lease, no live
      // writer owns the lock: a matching PID is then a reused one.
      if (age <= this.leaseMs) {
        if (lock.empty) throw new Error('Taskflow writer lock is invalid; owner has not written it yet');
        if (lock.host === null || lock.host === hostname() ? processAlive(lock.pid) : true) throw new Error('Taskflow data directory already has an active writer');
      }
      this.lock = await this.replaceStaleLock(text);
    }
    if (!this.lockWritten) await this.writeLock(this.lock);
    this.heartbeat = setInterval(() => { this.lock?.utimes(new Date(), new Date()).catch(() => {}); }, Math.max(10, Math.floor(this.leaseMs / 4)));
    this.heartbeat.unref?.();
    try {
      try { this.state = JSON.parse(await readFile(this.path, 'utf8')); }
      catch (error) { if (error.code !== 'ENOENT') throw new Error(`Cannot read Taskflow state; original file preserved: ${error.message}`); }
      if (this.state.schema !== 1 || !this.state.plans || !this.state.sessions || !Array.isArray(this.state.outbox)) throw new Error('Unsupported Taskflow state schema; migration required');
      return this;
    } catch (error) { await this.close(); throw error; }
  }
  async writeLock(handle) { this.lockContent = JSON.stringify({ pid: process.pid, host: hostname(), token: randomUUID() }); await handle.writeFile(this.lockContent); this.lockWritten = true; }
  /**
   * Replace a lock left by a dead or expired writer. Contenders that saw the
   * same stale lock must not each delete it: the second would remove the first
   * one's fresh lock and both would write. A short-lived breaker file
   * serialises the takeover, and the lock is re-read under it before deletion.
   */
  async replaceStaleLock(staleText) {
    const breaker = `${this.lockPath}.break`, busy = () => Object.assign(new Error('Taskflow writer lock is being replaced'), { code: 'EEXIST' });
    let guard;
    try { guard = await open(breaker, 'wx'); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      // A breaker outlives its holder only if that process crashed mid-takeover.
      const age = await stat(breaker).then(s => Date.now() - s.mtimeMs, e => { if (e.code === 'ENOENT') return 0; throw e; });
      if (age > STALE_BREAKER_MS) await unlink(breaker).catch(e => { if (e.code !== 'ENOENT') throw e; });
      throw busy();
    }
    try {
      const current = await readFile(this.lockPath, 'utf8').catch(e => { if (e.code === 'ENOENT') return null; throw e; });
      if (current !== staleText) throw busy();
      await unlink(this.lockPath);
      const lock = await open(this.lockPath, 'wx');
      // Write the content before releasing the breaker so the next contender sees a live owner.
      await this.writeLock(lock);
      return lock;
    } finally { await guard.close(); await unlink(breaker).catch(() => {}); }
  }
  read() { return structuredClone(this.state); }
  transaction(change) {
    const pending = this.tail.then(async () => {
      const next = this.read();
      const result = await change(next);
      next.revision++;
      const temp = `${this.path}.${randomUUID()}.tmp`;
      let handle;
      try {
        handle = await open(temp, 'wx'); await handle.writeFile(JSON.stringify(next)); await handle.sync(); await handle.close(); handle = undefined;
        await rename(temp, this.path);
      } catch (error) { await handle?.close(); await unlink(temp).catch(() => {}); throw error; }
      this.state = next;
      return result;
    });
    this.tail = pending.catch(() => {});
    return pending;
  }
  async close() {
    await this.tail; clearInterval(this.heartbeat);
    if (!this.lock) return;
    await this.lock.close(); this.lock = undefined;
    // Remove only our own lock: if this writer stalled past its lease and was
    // replaced, the file now belongs to the new writer.
    const current = await readFile(this.lockPath, 'utf8').catch(e => { if (e.code === 'ENOENT') return null; throw e; });
    if (current === this.lockContent) await unlink(this.lockPath).catch(e => { if (e.code !== 'ENOENT') throw e; });
  }
}

export class MemoryStore {
  constructor(state = emptyState()) { this.state = structuredClone(state); this.tail = Promise.resolve(); }
  read() { return structuredClone(this.state); }
  transaction(change) {
    const pending = this.tail.then(async () => { const next = this.read(); const result = await change(next); next.revision++; this.state = next; return result; });
    this.tail = pending.catch(() => {}); return pending;
  }
  async close() { await this.tail; }
}
