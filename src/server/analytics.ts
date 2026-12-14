import type { Request } from 'express';

export interface ClickMetadata {
  ipAddress: string;
  country: string;
  referrerHost: string;
  referrerUrl: string;
  deviceType: string;
  os: string;
  browser: string;
  language: string;
  userAgent: string;
}

export function extractClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  let ip = '';
  if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
    ip = forwarded.split(',')[0].trim();
  } else if (req.ip) {
    ip = req.ip;
  }
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  return ip.slice(0, 64) || 'Bilinmiyor';
}

export function parseUserAgent(uaRaw: string): {
  deviceType: string;
  os: string;
  browser: string;
} {
  const ua = uaRaw || '';
  const lower = ua.toLowerCase();

  const isBot =
    /bot|crawler|spider|slurp|facebookexternalhit|whatsapp|telegrambot|discordbot|curl|wget|python-requests|headless/i.test(
      ua
    );

  let deviceType = 'Masaüstü';
  if (isBot) {
    deviceType = 'Bot';
  } else if (/ipad|tablet|playbook|silk|(android(?!.*mobi))/i.test(ua)) {
    deviceType = 'Tablet';
  } else if (/mobile|iphone|ipod|android.*mobile|windows phone|blackberry/i.test(ua)) {
    deviceType = 'Mobil';
  }

  let os = 'Diğer';
  if (/iphone|ipad|ipod/i.test(ua)) {
    os = 'iOS';
  } else if (/android/i.test(ua)) {
    os = 'Android';
  } else if (/mac os x|macintosh/i.test(ua)) {
    os = 'macOS';
  } else if (/windows/i.test(ua)) {
    os = 'Windows';
  } else if (/cros/i.test(ua)) {
    os = 'ChromeOS';
  } else if (/linux/i.test(ua)) {
    os = 'Linux';
  }

  let browser = 'Diğer';
  if (isBot) {
    browser = 'Bot / İstemci';
  } else if (/edg\//i.test(ua)) {
    browser = 'Edge';
  } else if (/opr\/|opera/i.test(ua)) {
    browser = 'Opera';
  } else if (/samsungbrowser/i.test(ua)) {
    browser = 'Samsung Internet';
  } else if (/firefox|fxios/i.test(ua)) {
    browser = 'Firefox';
  } else if (/chrome|crios/i.test(ua)) {
    browser = 'Chrome';
  } else if (/safari/i.test(ua) && !lower.includes('chrome')) {
    browser = 'Safari';
  }

  return { deviceType, os, browser };
}

export function parseReferrer(refererRaw: string | undefined, ownHost: string | undefined): {
  referrerHost: string;
  referrerUrl: string;
} {
  if (!refererRaw) {
    return { referrerHost: 'Doğrudan', referrerUrl: '' };
  }
  try {
    const parsed = new URL(refererRaw);
    const host = parsed.hostname.replace(/^www\./i, '');
    const normalizedOwn = (ownHost || '').split(':')[0].replace(/^www\./i, '').toLowerCase();
    if (!host || (normalizedOwn && host.toLowerCase() === normalizedOwn)) {
      return { referrerHost: 'Doğrudan', referrerUrl: '' };
    }
    return {
      referrerHost: host.slice(0, 120),
      referrerUrl: parsed.toString().slice(0, 500),
    };
  } catch {
    return { referrerHost: 'Doğrudan', referrerUrl: '' };
  }
}

export function extractCountry(req: Request): string {
  const candidates = [
    req.headers['cf-ipcountry'],
    req.headers['x-country-code'],
    req.headers['x-vercel-ip-country'],
    req.headers['x-geo-country'],
    req.headers['x-appengine-country'],
  ];
  for (const val of candidates) {
    if (typeof val === 'string') {
      const code = val.trim().toUpperCase();
      if (/^[A-Z]{2}$/.test(code) && code !== 'XX' && code !== 'T1') {
        return code;
      }
    }
  }
  return 'Bilinmiyor';
}

export function extractLanguage(req: Request): string {
  const header = req.headers['accept-language'];
  if (typeof header !== 'string' || !header.trim()) return 'Bilinmiyor';
  const primary = header.split(',')[0].split(';')[0].trim();
  if (/^[a-zA-Z]{2}(-[a-zA-Z]{2})?$/.test(primary)) {
    return primary.slice(0, 10);
  }
  return 'Bilinmiyor';
}

export function extractClickMetadata(req: Request): ClickMetadata {
  const userAgent = (typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '').slice(0, 400);
  const { deviceType, os, browser } = parseUserAgent(userAgent);
  const { referrerHost, referrerUrl } = parseReferrer(
    typeof req.headers.referer === 'string' ? req.headers.referer : undefined,
    req.get('host')
  );

  return {
    ipAddress: extractClientIp(req),
    country: extractCountry(req),
    referrerHost,
    referrerUrl,
    deviceType,
    os,
    browser,
    language: extractLanguage(req),
    userAgent,
  };
}

export function getPublicBaseUrl(req: Request): string {
  const host = req.get('x-forwarded-host') || req.get('host');
  const proto = (req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim();
  if (host) {
    return `${proto}://${host}`;
  }
  const envUrl = process.env.APP_URL;
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  return 'http://localhost:3000';
}
