import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const sessionSecret = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

interface SessionEntry {
  username: string;
  expiresAt: number;
}

const activeSessions = new Map<string, SessionEntry>();

export const RESERVED_SLUGS = new Set([
  'api',
  'admin',
  'unlock',
  'status',
  'assets',
  'src',
  'health',
  'favicon.ico',
  'robots.txt',
  'sitemap.xml',
  'manifest.json',
  'login',
  'logout',
]);

export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password: string, storedHash: string, storedSalt: string): boolean {
  try {
    const derived = crypto.scryptSync(password, storedSalt, 64);
    const expected = Buffer.from(storedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function safeEqualText(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function signPayload(payload: string): string {
  return crypto.createHmac('sha256', sessionSecret).update(payload).digest('base64url');
}

function pruneExpiredSessions(): void {
  const now = Date.now();
  for (const [sid, entry] of activeSessions.entries()) {
    if (entry.expiresAt <= now) {
      activeSessions.delete(sid);
    }
  }
}

export function createSession(username: string): { token: string; expiresAt: string } {
  pruneExpiredSessions();
  const sid = crypto.randomBytes(24).toString('base64url');
  const expiresAtMs = Date.now() + SESSION_TTL_MS;
  activeSessions.set(sid, { username, expiresAt: expiresAtMs });
  const payload = `${sid}.${expiresAtMs}`;
  const sig = signPayload(payload);
  return {
    token: `${payload}.${sig}`,
    expiresAt: new Date(expiresAtMs).toISOString(),
  };
}

export function verifySession(token: string | undefined): { username: string; sid: string } | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [sid, expiresStr, sig] = parts;
  const payload = `${sid}.${expiresStr}`;
  const expectedSig = signPayload(payload);

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  const entry = activeSessions.get(sid);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    activeSessions.delete(sid);
    return null;
  }
  return { username: entry.username, sid };
}

export function revokeSession(token: string | undefined): void {
  const verified = verifySession(token);
  if (verified) {
    activeSessions.delete(verified.sid);
  }
}

export function extractBearerToken(req: Request): string | undefined {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return undefined;
  const token = auth.slice(7).trim();
  return token.length > 0 ? token : undefined;
}

export function validateTargetUrl(raw: unknown): { ok: true; url: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Geçerli bir hedef URL girin.' };
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, error: 'Hedef URL boş olamaz ve 2048 karakteri geçemez.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'URL geçerli biçimde değil (https:// ile başlamalı).' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Yalnızca http:// veya https:// bağlantıları desteklenir.' };
  }
  if (!parsed.hostname) {
    return { ok: false, error: 'Geçerli bir alan adı bulunamadı.' };
  }
  return { ok: true, url: parsed.toString() };
}

export function validateSlug(raw: unknown): { ok: true; slug: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Geçersiz kısa ad.' };
  }
  const slug = raw.trim();
  if (!/^[a-zA-Z0-9_-]{2,64}$/.test(slug)) {
    return {
      ok: false,
      error: 'Özel kısa ad 2-64 karakter olmalı; yalnızca harf, rakam, tire (-) ve alt çizgi (_) içerebilir.',
    };
  }
  if (RESERVED_SLUGS.has(slug.toLowerCase())) {
    return { ok: false, error: 'Bu kısa ad sistem tarafından ayrılmıştır.' };
  }
  return { ok: true, slug };
}

const SLUG_CHARSET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function generateRandomSlug(length: number = 6): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += SLUG_CHARSET[bytes[i] % SLUG_CHARSET.length];
  }
  return out;
}

export function csvEscape(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n') || safe.includes('\r')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function createRateLimiter(options: { windowMs: number; max: number }) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const key = req.ip || 'unknown';
    const current = hits.get(key);

    if (hits.size > 5000) {
      for (const [k, v] of hits.entries()) {
        if (v.resetAt <= now) hits.delete(k);
      }
    }

    if (!current || current.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + options.windowMs });
      return next();
    }

    if (current.count >= options.max) {
      res.status(429).json({ error: 'Çok fazla istek gönderildi. Lütfen biraz bekleyin.' });
      return;
    }

    current.count += 1;
    next();
  };
}
