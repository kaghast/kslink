import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export interface AdminConfigRow {
  id: number;
  username: string;
  password_hash: string;
  password_salt: string;
  created_at: string;
  updated_at: string;
}

export interface LinkRow {
  id: number;
  slug: string;
  target_url: string;
  title: string;
  password_hash: string | null;
  password_salt: string | null;
  expires_at: string | null;
  max_clicks: number | null;
  click_count: number;
  is_active: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ClickRow {
  id: number;
  link_id: number;
  clicked_at: string;
  ip_address: string;
  country: string;
  referrer_host: string;
  referrer_url: string;
  device_type: string;
  os: string;
  browser: string;
  language: string;
  user_agent: string;
}

export type ComputedLinkStatus = 'active' | 'expired' | 'limit_reached' | 'disabled';

export const dataDir = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(process.cwd(), 'data');

fs.mkdirSync(dataDir, { recursive: true });

export const dbPath = path.join(dataDir, 'kisalt.sqlite');

export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('synchronous = FULL');
db.pragma('busy_timeout = 5000');
db.pragma('wal_autocheckpoint = 100');

db.exec(`
  CREATE TABLE IF NOT EXISTS admin_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    username TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE COLLATE NOCASE,
    target_url TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    password_hash TEXT,
    password_salt TEXT,
    expires_at TEXT,
    max_clicks INTEGER,
    click_count INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_by TEXT NOT NULL DEFAULT 'admin',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS clicks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    link_id INTEGER NOT NULL,
    clicked_at TEXT NOT NULL,
    ip_address TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT 'Bilinmiyor',
    referrer_host TEXT NOT NULL DEFAULT 'Doğrudan',
    referrer_url TEXT NOT NULL DEFAULT '',
    device_type TEXT NOT NULL DEFAULT 'Diğer',
    os TEXT NOT NULL DEFAULT 'Diğer',
    browser TEXT NOT NULL DEFAULT 'Diğer',
    language TEXT NOT NULL DEFAULT 'Bilinmiyor',
    user_agent TEXT NOT NULL DEFAULT '',
    FOREIGN KEY (link_id) REFERENCES links(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_links_slug ON links(slug);
  CREATE INDEX IF NOT EXISTS idx_links_created_at ON links(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_clicks_link_date ON clicks(link_id, clicked_at DESC);
  CREATE INDEX IF NOT EXISTS idx_clicks_date ON clicks(clicked_at DESC);
`);

export function getAdminConfig(): AdminConfigRow | undefined {
  return db.prepare('SELECT * FROM admin_config WHERE id = 1').get() as AdminConfigRow | undefined;
}

export function claimAdminConfig(username: string, hash: string, salt: string): boolean {
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO admin_config (id, username, password_hash, password_salt, created_at, updated_at)
    VALUES (1, ?, ?, ?, ?, ?)
  `);
  const result = stmt.run(username, hash, salt, now, now);
  return result.changes === 1;
}

export function updateAdminConfig(username: string, hash: string, salt: string): void {
  const now = new Date().toISOString();
  const existing = getAdminConfig();
  if (existing) {
    db.prepare(`
      UPDATE admin_config
      SET username = ?, password_hash = ?, password_salt = ?, updated_at = ?
      WHERE id = 1
    `).run(username, hash, salt, now);
  } else {
    claimAdminConfig(username, hash, salt);
  }
}

export function getSetting(key: string, fallback: string): string {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : fallback;
}

export function setSetting(key: string, value: string): void {
  db.prepare(`
    INSERT INTO app_settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, value);
}

export function computeLinkStatus(link: LinkRow, nowMs: number = Date.now()): ComputedLinkStatus {
  if (!link.is_active) {
    return 'disabled';
  }
  if (link.expires_at) {
    const expMs = Date.parse(link.expires_at);
    if (!Number.isNaN(expMs) && expMs <= nowMs) {
      return 'expired';
    }
  }
  if (link.max_clicks !== null && link.click_count >= link.max_clicks) {
    return 'limit_reached';
  }
  return 'active';
}

export function serializeLink(link: LinkRow) {
  return {
    id: link.id,
    slug: link.slug,
    targetUrl: link.target_url,
    title: link.title,
    hasPassword: Boolean(link.password_hash),
    expiresAt: link.expires_at,
    maxClicks: link.max_clicks,
    clickCount: link.click_count,
    isActive: Boolean(link.is_active),
    status: computeLinkStatus(link),
    createdBy: link.created_by,
    createdAt: link.created_at,
    updatedAt: link.updated_at,
  };
}

export function getStorageInfo() {
  let fileSizeBytes = 0;
  try {
    fileSizeBytes = fs.statSync(dbPath).size;
  } catch {
    fileSizeBytes = 0;
  }
  const linkRow = db.prepare('SELECT COUNT(*) as count FROM links').get() as { count: number };
  const clickRow = db.prepare('SELECT COUNT(*) as count FROM clicks').get() as { count: number };
  return {
    dataDir,
    dbPath,
    fileSizeBytes,
    linkCount: linkRow.count,
    clickCount: clickRow.count,
  };
}

export function exportDatabaseSnapshot(): Buffer {
  try {
    db.pragma('wal_checkpoint(PASSIVE)');
  } catch {
    // Continue with serialize even if checkpoint is busy
  }
  return db.serialize();
}

let dbClosed = false;
export function checkpointAndCloseDb(): void {
  if (dbClosed) return;
  dbClosed = true;
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
  } catch {
    // Ignore checkpoint errors during shutdown
  }
  try {
    db.close();
  } catch {
    // Ignore close errors
  }
}
