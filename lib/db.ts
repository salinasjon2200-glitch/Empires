import fs from 'fs';
import path from 'path';

const DATA_DIR = path.join(process.cwd(), 'data');

function hasKV(): boolean {
  const hasUrl = !!process.env.KV_REST_API_URL;
  const hasToken = !!process.env.KV_REST_API_TOKEN;

  if (hasUrl !== hasToken) {
    throw new Error(
      'Database configuration error: KV_REST_API_URL and KV_REST_API_TOKEN must both be configured.'
    );
  }

  if (!hasUrl && process.env.VERCEL === '1') {
    throw new Error(
      'Production database unavailable. Configure Vercel KV before using Empires.'
    );
  }

  return hasUrl && hasToken;
}

async function kvCmd(command: unknown[]): Promise<unknown> {
  const url = process.env.KV_REST_API_URL!;
  const token = process.env.KV_REST_API_TOKEN!;
  const res = await fetch(`${url}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([command]),
    cache: 'no-store' as RequestCache,
  });
  if (!res.ok) throw new Error(`KV error: ${res.status}`);
  const data = await res.json() as Array<{ result: unknown; error?: string }>;
  if (data[0]?.error) throw new Error(`KV command error: ${data[0].error}`);
  return data[0]?.result ?? null;
}

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function safeKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9_\-]/g, '_');
}

function filePath(key: string): string {
  return path.join(DATA_DIR, safeKey(key) + '.json');
}

export async function dbGet<T>(key: string): Promise<T | null> {
  if (hasKV()) {
    const result = await kvCmd(['GET', key]) as string | null;
    if (result === null) return null;
    try { return JSON.parse(result) as T; } catch { return result as unknown as T; }
  }
  ensureDataDir();
  const fp = filePath(key);
  if (!fs.existsSync(fp)) return null;

  // Redis expires coordination locks automatically. Mirror that behavior in
  // the local file backend so expired or damaged locks cannot block a game
  // forever during local development.
  const isExpiringLock = key === 'turn:process-lock' ||
    key.endsWith(':turn:process-lock') ||
    key.endsWith(':join:registration-lock') ||
    key.endsWith(':turn:submission-lock') ||
    key.endsWith(':war:chest:write-lock');
  try {
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf-8')) as T;
    if (isExpiringLock) {
      const expiresAt = parsed && typeof parsed === 'object'
        ? (parsed as { expiresAt?: unknown }).expiresAt
        : undefined;
      if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
        fs.unlinkSync(fp);
        return null;
      }
    }
    return parsed;
  } catch {
    if (isExpiringLock) {
      try { fs.unlinkSync(fp); } catch { /* A concurrent cleanup may already have removed it. */ }
    }
    return null;
  }
}

export async function dbSet(key: string, value: unknown): Promise<void> {
  if (hasKV()) {
    await kvCmd(['SET', key, JSON.stringify(value)]);
    return;
  }
  ensureDataDir();
  fs.writeFileSync(filePath(key), JSON.stringify(value, null, 2), 'utf-8');
}

// Atomic create-if-absent used for short-lived process locks.
export async function dbSetNX(key: string, value: unknown, ttlSeconds = 900): Promise<boolean> {
  const ttl = Math.max(1, Math.floor(ttlSeconds));
  if (hasKV()) {
    const result = await kvCmd(['SET', key, JSON.stringify(value), 'NX', 'EX', ttl]);
    return result === 'OK';
  }

  ensureDataDir();
  const fp = filePath(key);
  try {
    const existing = await dbGet<{ expiresAt?: number }>(key);
    if (existing && (!existing.expiresAt || existing.expiresAt > Date.now())) return false;
    if (existing) await dbDel(key);
    const fd = fs.openSync(fp, 'wx');
    try {
      fs.writeFileSync(fd, JSON.stringify({ ...(typeof value === 'object' && value ? value as object : { value }), expiresAt: Date.now() + ttl * 1000 }), 'utf-8');
    } finally {
      fs.closeSync(fd);
    }
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw error;
  }
}

export async function dbDel(key: string): Promise<void> {
  if (hasKV()) {
    await kvCmd(['DEL', key]);
    return;
  }
  const fp = filePath(key);
  if (fs.existsSync(fp)) fs.unlinkSync(fp);
}

// List operations — stored as JSON arrays via GET/SET for consistency across KV and file modes
export async function dbLPush(key: string, ...values: unknown[]): Promise<void> {
  const current = await dbGet<unknown[]>(key) ?? [];
  await dbSet(key, [...values.reverse(), ...current]);
}

export async function dbRPush(key: string, ...values: unknown[]): Promise<void> {
  const current = await dbGet<unknown[]>(key) ?? [];
  await dbSet(key, [...current, ...values]);
}

export async function dbLRange<T>(key: string, start: number, end: number): Promise<T[]> {
  const all = await dbGet<T[]>(key) ?? [];
  if (end === -1) return all.slice(start);
  return all.slice(start, end + 1);
}

export async function dbLLen(key: string): Promise<number> {
  const all = await dbGet<unknown[]>(key) ?? [];
  return all.length;
}

export async function dbLTrim(key: string, maxLen: number): Promise<void> {
  const all = await dbGet<unknown[]>(key) ?? [];
  if (all.length > maxLen) await dbSet(key, all.slice(-maxLen));
}

export async function dbKeys(pattern: string): Promise<string[]> {
  if (hasKV()) {
    return (await kvCmd(['KEYS', pattern]) as string[]) ?? [];
  }
  ensureDataDir();
  const files = fs.readdirSync(DATA_DIR);
  // File mode stores keys through safeKey(), which replaces colons and other
  // punctuation with underscores. Normalize fixed pattern characters while
  // preserving wildcard characters so scans work in both database backends.
  const safePattern = pattern.replace(/[^a-zA-Z0-9_*-]/g, '_');
  const regex = new RegExp('^' + safePattern.replace(/\*/g, '.*') + '\\.json$');
  return files
    .filter(f => regex.test(f))
    .map(f => f.replace(/\.json$/, ''));
}
