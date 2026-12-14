import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  db,
  getAdminConfig,
  claimAdminConfig,
  updateAdminConfig,
  computeLinkStatus,
  serializeLink,
  getStorageInfo,
  exportDatabaseSnapshot,
  checkpointAndCloseDb,
} from './src/server/db.ts';
import type { LinkRow, ClickRow } from './src/server/db.ts';
import {
  hashPassword,
  verifyPassword,
  safeEqualText,
  createSession,
  verifySession,
  revokeSession,
  extractBearerToken,
  validateTargetUrl,
  validateSlug,
  generateRandomSlug,
  csvEscape,
  createRateLimiter,
  RESERVED_SLUGS,
} from './src/server/security.ts';
import { extractClickMetadata, getPublicBaseUrl } from './src/server/analytics.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

function getEnvAdminCredentials(): { username: string; password: string } | null {
  const password = (process.env.ADMIN_PASSWORD || '').trim();
  if (!password) return null;
  const username = (process.env.ADMIN_USERNAME || 'kemalsahincom').trim() || 'kemalsahincom';
  return { username, password };
}

interface AuthedRequest extends Request {
  adminUser?: string;
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const session = verifySession(token);
  if (!session) {
    res.status(401).json({ error: 'Oturum gerekli. Lütfen admin paneline giriş yapın.' });
    return;
  }
  req.adminUser = session.username;
  next();
}

function parseOptionalExpiresAt(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Geçersiz son geçerlilik tarihi.' };
  }
  const parsed = Date.parse(raw);
  if (Number.isNaN(parsed)) {
    return { ok: false, error: 'Son geçerlilik tarihi anlaşılamadı.' };
  }
  return { ok: true, value: new Date(parsed).toISOString() };
}

function parseOptionalMaxClicks(raw: unknown): { ok: true; value: number | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, value: null };
  }
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1 || num > 10_000_000) {
    return { ok: false, error: 'Maksimum tıklama sayısı 1 ile 10.000.000 arasında tam sayı olmalıdır.' };
  }
  return { ok: true, value: num };
}

function parseOptionalPassword(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string' || raw.length < 2 || raw.length > 128) {
    return { ok: false, error: 'Link şifresi 2 ile 128 karakter arasında olmalıdır.' };
  }
  return { ok: true, value: raw };
}

function allocateUniqueSlug(requestedSlug: unknown): { ok: true; slug: string } | { ok: false; error: string; status: number } {
  if (typeof requestedSlug === 'string' && requestedSlug.trim().length > 0) {
    const validated = validateSlug(requestedSlug);
    if (!validated.ok) {
      return { ok: false, error: validated.error, status: 400 };
    }
    const existing = db.prepare('SELECT id FROM links WHERE slug = ?').get(validated.slug);
    if (existing) {
      return { ok: false, error: 'Bu özel kısa ad zaten kullanımda. Başka bir ad deneyin.', status: 409 };
    }
    return { ok: true, slug: validated.slug };
  }

  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = generateRandomSlug(attempt < 5 ? 6 : 8);
    if (RESERVED_SLUGS.has(candidate)) continue;
    const existing = db.prepare('SELECT id FROM links WHERE slug = ?').get(candidate);
    if (!existing) {
      return { ok: true, slug: candidate };
    }
  }
  return { ok: false, error: 'Benzersiz kısa link üretilemedi, tekrar deneyin.', status: 500 };
}

const recordClickAndIncrement = db.transaction((linkId: number, meta: ReturnType<typeof extractClickMetadata>) => {
  const updated = db
    .prepare(
      `UPDATE links
       SET click_count = click_count + 1
       WHERE id = ? AND is_active = 1 AND (max_clicks IS NULL OR click_count < max_clicks)`
    )
    .run(linkId);

  if (updated.changes === 0) {
    return false;
  }

  db.prepare(
    `INSERT INTO clicks (
      link_id, clicked_at, ip_address, country, referrer_host, referrer_url,
      device_type, os, browser, language, user_agent
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    linkId,
    new Date().toISOString(),
    meta.ipAddress,
    meta.country,
    meta.referrerHost,
    meta.referrerUrl,
    meta.deviceType,
    meta.os,
    meta.browser,
    meta.language,
    meta.userAgent
  );

  return true;
});

function buildDailySeries(days: number, rows: Array<{ day: string; count: number }>) {
  const map = new Map<string, number>();
  for (const r of rows) {
    map.set(r.day, r.count);
  }
  const result: Array<{ date: string; count: number }> = [];
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 86_400_000);
    const key = d.toISOString().slice(0, 10);
    result.push({ date: key, count: map.get(key) || 0 });
  }
  return result;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  const authRateLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 30 });
  const unlockRateLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 30 });

  // Healthcheck for Coolify / Docker
  app.get('/api/health', (_req, res) => {
    try {
      db.prepare('SELECT 1').get();
      res.json({ status: 'ok' });
    } catch {
      res.status(500).json({ status: 'error' });
    }
  });

  // Public status/meta for password gate and status screens (never leaks targetUrl)
  app.get('/api/public/link-meta/:slug', (req, res) => {
    const slug = String(req.params.slug || '').trim();
    const link = db.prepare('SELECT * FROM links WHERE slug = ?').get(slug) as LinkRow | undefined;
    if (!link) {
      res.status(404).json({ status: 'not_found', slug });
      return;
    }
    const status = computeLinkStatus(link);
    if (status !== 'active') {
      res.json({
        slug: link.slug,
        title: link.title,
        status,
        expiresAt: link.expires_at,
        maxClicks: link.max_clicks,
        clickCount: link.click_count,
      });
      return;
    }
    res.json({
      slug: link.slug,
      title: link.title,
      status: link.password_hash ? 'password_required' : 'active',
      expiresAt: link.expires_at,
      maxClicks: link.max_clicks,
      clickCount: link.click_count,
    });
  });

  // Unlock password-protected short link
  app.post('/api/public/unlock/:slug', unlockRateLimiter, (req, res) => {
    const slug = String(req.params.slug || '').trim();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const link = db.prepare('SELECT * FROM links WHERE slug = ?').get(slug) as LinkRow | undefined;

    if (!link) {
      res.status(404).json({ error: 'Bağlantı bulunamadı.' });
      return;
    }

    const status = computeLinkStatus(link);
    if (status === 'disabled') {
      res.status(410).json({ error: 'Bu bağlantı devre dışı bırakılmış.' });
      return;
    }
    if (status === 'expired') {
      res.status(410).json({ error: 'Bu bağlantının geçerlilik süresi dolmuş.' });
      return;
    }
    if (status === 'limit_reached') {
      res.status(410).json({ error: 'Bu bağlantı maksimum tıklama limitine ulaşmış.' });
      return;
    }

    if (link.password_hash && link.password_salt) {
      if (!password || !verifyPassword(password, link.password_hash, link.password_salt)) {
        res.status(401).json({ error: 'Şifre hatalı. Lütfen tekrar deneyin.' });
        return;
      }
    }

    const meta = extractClickMetadata(req);
    const recorded = recordClickAndIncrement(link.id, meta);
    if (!recorded) {
      res.status(410).json({ error: 'Bu bağlantı maksimum tıklama limitine ulaşmış.' });
      return;
    }

    res.json({ targetUrl: link.target_url });
  });

  // Admin auth status
  app.get('/api/admin/auth-status', (req, res) => {
    const envCreds = getEnvAdminCredentials();
    const dbConfig = getAdminConfig();
    const session = verifySession(extractBearerToken(req));
    const needsSetup = !envCreds && !dbConfig;

    res.json({
      needsSetup,
      envConfigured: Boolean(envCreds),
      authenticated: Boolean(session),
      username: session ? session.username : null,
    });
  });

  // One-time admin claim when ADMIN_PASSWORD env var is unset and DB has no admin yet
  app.post('/api/admin/setup', authRateLimiter, (req, res) => {
    if (getEnvAdminCredentials()) {
      res.status(409).json({ error: 'Admin bilgileri ortam değişkenleri ile yapılandırılmış.' });
      return;
    }

    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (username.length < 3 || username.length > 64) {
      res.status(400).json({ error: 'Kullanıcı adı 3 ile 64 karakter arasında olmalıdır.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Şifre en az 6 karakter olmalıdır.' });
      return;
    }

    const { hash, salt } = hashPassword(password);
    const claimed = claimAdminConfig(username, hash, salt);
    if (!claimed) {
      res.status(409).json({ error: 'İlk kurulum zaten tamamlanmış. Lütfen giriş yapın.' });
      return;
    }

    const session = createSession(username);
    res.status(201).json({
      token: session.token,
      username,
      expiresAt: session.expiresAt,
    });
  });

  // Admin login
  app.post('/api/admin/login', authRateLimiter, (req, res) => {
    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!username || !password) {
      res.status(400).json({ error: 'Kullanıcı adı ve şifre gereklidir.' });
      return;
    }

    const envCreds = getEnvAdminCredentials();
    if (envCreds) {
      const okUser = safeEqualText(username, envCreds.username);
      const okPass = safeEqualText(password, envCreds.password);
      if (!okUser || !okPass) {
        res.status(401).json({ error: 'Kullanıcı adı veya şifre hatalı.' });
        return;
      }
      const session = createSession(envCreds.username);
      res.json({ token: session.token, username: envCreds.username, expiresAt: session.expiresAt });
      return;
    }

    const dbConfig = getAdminConfig();
    if (!dbConfig) {
      res.status(409).json({ error: 'Admin hesabı henüz kurulmamış.' });
      return;
    }

    const okUser = safeEqualText(username, dbConfig.username);
    const okPass = verifyPassword(password, dbConfig.password_hash, dbConfig.password_salt);
    if (!okUser || !okPass) {
      res.status(401).json({ error: 'Kullanıcı adı veya şifre hatalı.' });
      return;
    }

    const session = createSession(dbConfig.username);
    res.json({ token: session.token, username: dbConfig.username, expiresAt: session.expiresAt });
  });

  // Admin logout
  app.post('/api/admin/logout', (req, res) => {
    revokeSession(extractBearerToken(req));
    res.json({ ok: true });
  });

  // Update admin credentials (only when not overridden by env var)
  app.put('/api/admin/credentials', requireAdmin, (req: AuthedRequest, res) => {
    if (getEnvAdminCredentials()) {
      res.status(400).json({
        error: 'Admin bilgileri Coolify/ortam değişkenlerinden (ADMIN_PASSWORD) yönetiliyor.',
      });
      return;
    }

    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    const dbConfig = getAdminConfig();
    if (!dbConfig || !verifyPassword(currentPassword, dbConfig.password_hash, dbConfig.password_salt)) {
      res.status(401).json({ error: 'Mevcut şifre doğrulanamadı.' });
      return;
    }

    if (newUsername.length < 3 || newUsername.length > 64) {
      res.status(400).json({ error: 'Kullanıcı adı 3 ile 64 karakter arasında olmalıdır.' });
      return;
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      res.status(400).json({ error: 'Yeni şifre en az 6 karakter olmalıdır.' });
      return;
    }

    const { hash, salt } = hashPassword(newPassword);
    updateAdminConfig(newUsername, hash, salt);
    const session = createSession(newUsername);
    res.json({ ok: true, username: newUsername, token: session.token });
  });

  // Admin overview analytics (Bento Dashboard)
  app.get('/api/admin/overview', requireAdmin, (req, res) => {
    const daysParam = Number(req.query.days);
    const days = daysParam === 30 ? 30 : 7;
    const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();
    const last24hIso = new Date(Date.now() - 86_400_000).toISOString();

    const allLinks = db.prepare('SELECT * FROM links ORDER BY created_at DESC').all() as LinkRow[];
    const nowMs = Date.now();

    let activeLinks = 0;
    let protectedLinks = 0;
    let totalClicks = 0;

    for (const l of allLinks) {
      if (computeLinkStatus(l, nowMs) === 'active') activeLinks += 1;
      if (l.password_hash) protectedLinks += 1;
      totalClicks += l.click_count;
    }

    const clicksLast24hRow = db
      .prepare('SELECT COUNT(*) as count FROM clicks WHERE clicked_at >= ?')
      .get(last24hIso) as { count: number };

    const uniqueVisitorsRow = db
      .prepare('SELECT COUNT(DISTINCT ip_address) as count FROM clicks WHERE clicked_at >= ?')
      .get(sinceIso) as { count: number };

    const dailyRows = db
      .prepare(
        `SELECT substr(clicked_at, 1, 10) as day, COUNT(*) as count
         FROM clicks
         WHERE clicked_at >= ?
         GROUP BY day
         ORDER BY day ASC`
      )
      .all(sinceIso) as Array<{ day: string; count: number }>;

    const topReferrers = db
      .prepare(
        `SELECT referrer_host as label, COUNT(*) as count
         FROM clicks
         GROUP BY referrer_host
         ORDER BY count DESC
         LIMIT 6`
      )
      .all() as Array<{ label: string; count: number }>;

    const devices = db
      .prepare(
        `SELECT device_type as label, COUNT(*) as count
         FROM clicks
         GROUP BY device_type
         ORDER BY count DESC`
      )
      .all() as Array<{ label: string; count: number }>;

    const browsers = db
      .prepare(
        `SELECT browser as label, COUNT(*) as count
         FROM clicks
         GROUP BY browser
         ORDER BY count DESC
         LIMIT 6`
      )
      .all() as Array<{ label: string; count: number }>;

    const operatingSystems = db
      .prepare(
        `SELECT os as label, COUNT(*) as count
         FROM clicks
         GROUP BY os
         ORDER BY count DESC
         LIMIT 6`
      )
      .all() as Array<{ label: string; count: number }>;

    const topLinks = [...allLinks]
      .sort((a, b) => b.click_count - a.click_count)
      .slice(0, 5)
      .map(serializeLink);

    const recentClicks = db
      .prepare(
        `SELECT c.id, c.clicked_at, c.ip_address, c.country, c.referrer_host,
                c.device_type, c.os, c.browser, c.language, l.slug, l.id as link_id
         FROM clicks c
         INNER JOIN links l ON l.id = c.link_id
         ORDER BY c.clicked_at DESC
         LIMIT 12`
      )
      .all();

    res.json({
      baseUrl: getPublicBaseUrl(req),
      kpis: {
        totalLinks: allLinks.length,
        activeLinks,
        protectedLinks,
        totalClicks,
        clicksLast24h: clicksLast24hRow.count,
        uniqueVisitorsPeriod: uniqueVisitorsRow.count,
      },
      timeline: buildDailySeries(days, dailyRows),
      topLinks,
      breakdowns: {
        referrers: topReferrers,
        devices,
        browsers,
        operatingSystems,
      },
      recentClicks,
    });
  });

  // List all links with filtering
  app.get('/api/admin/links', requireAdmin, (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';

    const rows = db.prepare('SELECT * FROM links ORDER BY created_at DESC').all() as LinkRow[];
    const nowMs = Date.now();

    const filtered = rows
      .map((row) => ({
        ...serializeLink(row),
        status: computeLinkStatus(row, nowMs),
      }))
      .filter((item) => {
        if (q) {
          const match =
            item.slug.toLowerCase().includes(q) ||
            item.targetUrl.toLowerCase().includes(q) ||
            item.title.toLowerCase().includes(q);
          if (!match) return false;
        }
        if (statusFilter === 'all') return true;
        if (statusFilter === 'protected') return item.hasPassword;
        return item.status === statusFilter;
      });

    res.json({
      baseUrl: getPublicBaseUrl(req),
      links: filtered,
    });
  });

  // Admin create link
  app.post('/api/admin/links', requireAdmin, (req, res) => {
    const urlCheck = validateTargetUrl(req.body?.targetUrl);
    if (!urlCheck.ok) {
      res.status(400).json({ error: urlCheck.error });
      return;
    }

    const slugAlloc = allocateUniqueSlug(req.body?.slug);
    if (!slugAlloc.ok) {
      res.status(slugAlloc.status).json({ error: slugAlloc.error });
      return;
    }

    const expCheck = parseOptionalExpiresAt(req.body?.expiresAt);
    if (!expCheck.ok) {
      res.status(400).json({ error: expCheck.error });
      return;
    }

    const maxCheck = parseOptionalMaxClicks(req.body?.maxClicks);
    if (!maxCheck.ok) {
      res.status(400).json({ error: maxCheck.error });
      return;
    }

    const pwCheck = parseOptionalPassword(req.body?.password);
    if (!pwCheck.ok) {
      res.status(400).json({ error: pwCheck.error });
      return;
    }

    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) : '';
    const isActive = req.body?.isActive === false ? 0 : 1;
    const hashed = pwCheck.value ? hashPassword(pwCheck.value) : null;
    const now = new Date().toISOString();

    const insert = db
      .prepare(
        `INSERT INTO links (
          slug, target_url, title, password_hash, password_salt,
          expires_at, max_clicks, is_active, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'admin', ?, ?)`
      )
      .run(
        slugAlloc.slug,
        urlCheck.url,
        title,
        hashed ? hashed.hash : null,
        hashed ? hashed.salt : null,
        expCheck.value,
        maxCheck.value,
        isActive,
        now,
        now
      );

    const created = db.prepare('SELECT * FROM links WHERE id = ?').get(insert.lastInsertRowid) as LinkRow;
    res.status(201).json({
      link: serializeLink(created),
      shortUrl: `${getPublicBaseUrl(req)}/${created.slug}`,
    });
  });

  // Admin update link
  app.patch('/api/admin/links/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) {
      res.status(400).json({ error: 'Geçersiz link kimliği.' });
      return;
    }

    const existing = db.prepare('SELECT * FROM links WHERE id = ?').get(id) as LinkRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Link bulunamadı.' });
      return;
    }

    let nextTargetUrl = existing.target_url;
    if (req.body?.targetUrl !== undefined) {
      const urlCheck = validateTargetUrl(req.body.targetUrl);
      if (!urlCheck.ok) {
        res.status(400).json({ error: urlCheck.error });
        return;
      }
      nextTargetUrl = urlCheck.url;
    }

    let nextSlug = existing.slug;
    if (req.body?.slug !== undefined && String(req.body.slug).trim() !== existing.slug) {
      const slugCheck = validateSlug(req.body.slug);
      if (!slugCheck.ok) {
        res.status(400).json({ error: slugCheck.error });
        return;
      }
      const conflict = db
        .prepare('SELECT id FROM links WHERE slug = ? AND id != ?')
        .get(slugCheck.slug, id);
      if (conflict) {
        res.status(409).json({ error: 'Bu özel kısa ad başka bir link tarafından kullanılıyor.' });
        return;
      }
      nextSlug = slugCheck.slug;
    }

    const nextTitle =
      req.body?.title !== undefined
        ? String(req.body.title).trim().slice(0, 120)
        : existing.title;

    let nextExpiresAt = existing.expires_at;
    if (req.body?.expiresAt !== undefined) {
      const expCheck = parseOptionalExpiresAt(req.body.expiresAt);
      if (!expCheck.ok) {
        res.status(400).json({ error: expCheck.error });
        return;
      }
      nextExpiresAt = expCheck.value;
    }

    let nextMaxClicks = existing.max_clicks;
    if (req.body?.maxClicks !== undefined) {
      const maxCheck = parseOptionalMaxClicks(req.body.maxClicks);
      if (!maxCheck.ok) {
        res.status(400).json({ error: maxCheck.error });
        return;
      }
      nextMaxClicks = maxCheck.value;
    }

    let nextPasswordHash = existing.password_hash;
    let nextPasswordSalt = existing.password_salt;
    if (req.body?.clearPassword === true) {
      nextPasswordHash = null;
      nextPasswordSalt = null;
    } else if (typeof req.body?.password === 'string' && req.body.password.length > 0) {
      const pwCheck = parseOptionalPassword(req.body.password);
      if (!pwCheck.ok) {
        res.status(400).json({ error: pwCheck.error });
        return;
      }
      if (pwCheck.value) {
        const hashed = hashPassword(pwCheck.value);
        nextPasswordHash = hashed.hash;
        nextPasswordSalt = hashed.salt;
      }
    }

    const nextIsActive =
      req.body?.isActive !== undefined ? (req.body.isActive ? 1 : 0) : existing.is_active;

    const resetClicks = req.body?.resetClicks === true;
    const now = new Date().toISOString();

    db.transaction(() => {
      db.prepare(
        `UPDATE links
         SET slug = ?, target_url = ?, title = ?, password_hash = ?, password_salt = ?,
             expires_at = ?, max_clicks = ?, is_active = ?,
             click_count = CASE WHEN ? = 1 THEN 0 ELSE click_count END,
             updated_at = ?
         WHERE id = ?`
      ).run(
        nextSlug,
        nextTargetUrl,
        nextTitle,
        nextPasswordHash,
        nextPasswordSalt,
        nextExpiresAt,
        nextMaxClicks,
        nextIsActive,
        resetClicks ? 1 : 0,
        now,
        id
      );

      if (resetClicks) {
        db.prepare('DELETE FROM clicks WHERE link_id = ?').run(id);
      }
    })();

    const updated = db.prepare('SELECT * FROM links WHERE id = ?').get(id) as LinkRow;
    res.json({
      link: serializeLink(updated),
      shortUrl: `${getPublicBaseUrl(req)}/${updated.slug}`,
    });
  });

  // Admin delete link
  app.delete('/api/admin/links/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) {
      res.status(400).json({ error: 'Geçersiz link kimliği.' });
      return;
    }
    const result = db.prepare('DELETE FROM links WHERE id = ?').run(id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Link bulunamadı.' });
      return;
    }
    res.json({ ok: true });
  });

  // Per-link detailed analytics
  app.get('/api/admin/links/:id/analytics', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) {
      res.status(400).json({ error: 'Geçersiz link kimliği.' });
      return;
    }

    const link = db.prepare('SELECT * FROM links WHERE id = ?').get(id) as LinkRow | undefined;
    if (!link) {
      res.status(404).json({ error: 'Link bulunamadı.' });
      return;
    }

    const daysParam = Number(req.query.days);
    const days = daysParam === 30 ? 30 : 7;
    const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();
    const last24hIso = new Date(Date.now() - 86_400_000).toISOString();

    const uniqueIpsRow = db
      .prepare('SELECT COUNT(DISTINCT ip_address) as count FROM clicks WHERE link_id = ?')
      .get(id) as { count: number };

    const last24hRow = db
      .prepare('SELECT COUNT(*) as count FROM clicks WHERE link_id = ? AND clicked_at >= ?')
      .get(id, last24hIso) as { count: number };

    const dailyRows = db
      .prepare(
        `SELECT substr(clicked_at, 1, 10) as day, COUNT(*) as count
         FROM clicks
         WHERE link_id = ? AND clicked_at >= ?
         GROUP BY day
         ORDER BY day ASC`
      )
      .all(id, sinceIso) as Array<{ day: string; count: number }>;

    const referrers = db
      .prepare(
        `SELECT referrer_host as label, COUNT(*) as count
         FROM clicks WHERE link_id = ?
         GROUP BY referrer_host ORDER BY count DESC LIMIT 10`
      )
      .all(id) as Array<{ label: string; count: number }>;

    const devices = db
      .prepare(
        `SELECT device_type as label, COUNT(*) as count
         FROM clicks WHERE link_id = ?
         GROUP BY device_type ORDER BY count DESC`
      )
      .all(id) as Array<{ label: string; count: number }>;

    const operatingSystems = db
      .prepare(
        `SELECT os as label, COUNT(*) as count
         FROM clicks WHERE link_id = ?
         GROUP BY os ORDER BY count DESC LIMIT 8`
      )
      .all(id) as Array<{ label: string; count: number }>;

    const browsers = db
      .prepare(
        `SELECT browser as label, COUNT(*) as count
         FROM clicks WHERE link_id = ?
         GROUP BY browser ORDER BY count DESC LIMIT 8`
      )
      .all(id) as Array<{ label: string; count: number }>;

    const countries = db
      .prepare(
        `SELECT country as label, COUNT(*) as count
         FROM clicks WHERE link_id = ?
         GROUP BY country ORDER BY count DESC LIMIT 10`
      )
      .all(id) as Array<{ label: string; count: number }>;

    const languages = db
      .prepare(
        `SELECT language as label, COUNT(*) as count
         FROM clicks WHERE link_id = ?
         GROUP BY language ORDER BY count DESC LIMIT 8`
      )
      .all(id) as Array<{ label: string; count: number }>;

    const recentClicks = db
      .prepare(
        `SELECT id, clicked_at, ip_address, country, referrer_host, referrer_url,
                device_type, os, browser, language, user_agent
         FROM clicks
         WHERE link_id = ?
         ORDER BY clicked_at DESC
         LIMIT 150`
      )
      .all(id) as ClickRow[];

    res.json({
      baseUrl: getPublicBaseUrl(req),
      link: serializeLink(link),
      summary: {
        totalClicks: link.click_count,
        uniqueIps: uniqueIpsRow.count,
        clicksLast24h: last24hRow.count,
        remainingClicks:
          link.max_clicks !== null ? Math.max(0, link.max_clicks - link.click_count) : null,
      },
      timeline: buildDailySeries(days, dailyRows),
      breakdowns: {
        referrers,
        devices,
        operatingSystems,
        browsers,
        countries,
        languages,
      },
      recentClicks,
    });
  });

  // Export per-link clicks as CSV
  app.get('/api/admin/links/:id/export.csv', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) {
      res.status(400).json({ error: 'Geçersiz link kimliği.' });
      return;
    }
    const link = db.prepare('SELECT slug FROM links WHERE id = ?').get(id) as
      | { slug: string }
      | undefined;
    if (!link) {
      res.status(404).json({ error: 'Link bulunamadı.' });
      return;
    }

    const clicks = db
      .prepare(
        `SELECT clicked_at, ip_address, country, referrer_host, referrer_url,
                device_type, os, browser, language
         FROM clicks
         WHERE link_id = ?
         ORDER BY clicked_at DESC
         LIMIT 50000`
      )
      .all(id) as Array<{
      clicked_at: string;
      ip_address: string;
      country: string;
      referrer_host: string;
      referrer_url: string;
      device_type: string;
      os: string;
      browser: string;
      language: string;
    }>;

    const header = [
      'Tarih (UTC)',
      'IP Adresi',
      'Ülke',
      'Kaynak',
      'Referrer URL',
      'Cihaz',
      'İşletim Sistemi',
      'Tarayıcı',
      'Dil',
    ].join(',');

    const lines = clicks.map((c) =>
      [
        csvEscape(c.clicked_at),
        csvEscape(c.ip_address),
        csvEscape(c.country),
        csvEscape(c.referrer_host),
        csvEscape(c.referrer_url),
        csvEscape(c.device_type),
        csvEscape(c.os),
        csvEscape(c.browser),
        csvEscape(c.language),
      ].join(',')
    );

    const safeFileName = link.slug.replace(/[^a-zA-Z0-9_-]/g, '_');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="kisalt-${safeFileName}-analiz.csv"`);
    res.send(`\uFEFF${header}\n${lines.join('\n')}`);
  });

  // Admin settings & storage info
  app.get('/api/admin/settings', requireAdmin, (req, res) => {
    res.json({
      envConfigured: Boolean(getEnvAdminCredentials()),
      baseUrl: getPublicBaseUrl(req),
      storage: getStorageInfo(),
    });
  });

  // Consistent SQLite backup download (WAL-safe in-memory snapshot)
  app.get('/api/admin/backup.sqlite', requireAdmin, (_req, res) => {
    const buffer = exportDatabaseSnapshot();
    const dateStamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/x-sqlite3');
    res.setHeader('Content-Disposition', `attachment; filename="kisalt-yedek-${dateStamp}.sqlite"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  });

  // Short link redirect handler (only matches existing single-segment non-reserved slugs)
  app.get('/:slug', (req, res, next) => {
    const slug = req.params.slug;
    if (
      !slug ||
      slug.startsWith('@') ||
      slug.includes('.') ||
      RESERVED_SLUGS.has(slug.toLowerCase())
    ) {
      return next();
    }

    const link = db.prepare('SELECT * FROM links WHERE slug = ?').get(slug) as LinkRow | undefined;
    if (!link) {
      return next();
    }

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');

    const status = computeLinkStatus(link);
    if (status === 'disabled' || status === 'expired' || status === 'limit_reached') {
      res.redirect(302, `/status/${encodeURIComponent(link.slug)}?reason=${status}`);
      return;
    }

    if (link.password_hash) {
      res.redirect(302, `/unlock/${encodeURIComponent(link.slug)}`);
      return;
    }

    const meta = extractClickMetadata(req);
    const recorded = recordClickAndIncrement(link.id, meta);
    if (!recorded) {
      res.redirect(302, `/status/${encodeURIComponent(link.slug)}?reason=limit_reached`);
      return;
    }

    res.redirect(302, link.target_url);
  });

  // Frontend serving: Vite middleware in dev, static dist/ in production
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(503).send('Uygulama derlenmemiş. Önce npm run build çalıştırın.');
      }
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kısalt sunucusu http://0.0.0.0:${PORT} adresinde çalışıyor.`);
  });

  let shuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} alındı, veritabanı senkronize edilip kapatılıyor...`);
    server.close(() => {
      checkpointAndCloseDb();
      process.exit(0);
    });
    setTimeout(() => {
      checkpointAndCloseDb();
      process.exit(0);
    }, 8000).unref();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Sunucu başlatılamadı:', err);
  process.exit(1);
});
