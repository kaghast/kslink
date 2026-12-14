export type LinkStatus = 'active' | 'expired' | 'limit_reached' | 'disabled';

export interface LinkItem {
  id: number;
  slug: string;
  targetUrl: string;
  title: string;
  hasPassword: boolean;
  expiresAt: string | null;
  maxClicks: number | null;
  clickCount: number;
  isActive: boolean;
  status: LinkStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface BreakdownItem {
  label: string;
  count: number;
}

export interface TimelinePoint {
  date: string;
  count: number;
}

export interface ClickLogItem {
  id: number;
  clicked_at: string;
  ip_address: string;
  country: string;
  referrer_host: string;
  referrer_url?: string;
  device_type: string;
  os: string;
  browser: string;
  language: string;
  user_agent?: string;
  slug?: string;
  link_id?: number;
}

export interface OverviewData {
  baseUrl: string;
  kpis: {
    totalLinks: number;
    activeLinks: number;
    protectedLinks: number;
    totalClicks: number;
    clicksLast24h: number;
    uniqueVisitorsPeriod: number;
  };
  timeline: TimelinePoint[];
  topLinks: LinkItem[];
  breakdowns: {
    referrers: BreakdownItem[];
    devices: BreakdownItem[];
    browsers: BreakdownItem[];
    operatingSystems: BreakdownItem[];
  };
  recentClicks: ClickLogItem[];
}

export interface LinkAnalyticsData {
  baseUrl: string;
  link: LinkItem;
  summary: {
    totalClicks: number;
    uniqueIps: number;
    clicksLast24h: number;
    remainingClicks: number | null;
  };
  timeline: TimelinePoint[];
  breakdowns: {
    referrers: BreakdownItem[];
    devices: BreakdownItem[];
    operatingSystems: BreakdownItem[];
    browsers: BreakdownItem[];
    countries: BreakdownItem[];
    languages: BreakdownItem[];
  };
  recentClicks: ClickLogItem[];
}

export interface AuthStatus {
  needsSetup: boolean;
  envConfigured: boolean;
  authenticated: boolean;
  username: string | null;
}

export interface StorageInfo {
  dataDir: string;
  dbPath: string;
  fileSizeBytes: number;
  linkCount: number;
  clickCount: number;
}

export interface AdminSettings {
  envConfigured: boolean;
  baseUrl: string;
  storage?: StorageInfo;
}
