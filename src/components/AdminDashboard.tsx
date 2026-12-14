import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowUpRight,
  BarChart3,
  Check,
  Copy,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import type { AdminSettings, LinkItem, OverviewData } from '../types';
import {
  apiFetch,
  copyText,
  formatDateTime,
  formatShortDate,
  getStatusMeta,
} from '../lib/api';
import { BreakdownList, TimelineChart } from './Charts';
import { InstantShortenerCard } from './InstantShortenerCard';
import { LinkAnalyticsView } from './LinkAnalyticsView';
import { LinkFormModal } from './LinkFormModal';
import { QrModal } from './QrModal';

type AdminTab = 'overview' | 'links' | 'coolify' | 'settings';
type StatusFilter = 'all' | 'active' | 'protected' | 'expired' | 'limit_reached' | 'disabled';

interface AdminDashboardProps {
  token: string;
  username: string;
  onLogout: () => void;
  onTokenRefreshed: (newToken: string, newUsername: string) => void;
}

export function AdminDashboard({
  token,
  username,
  onLogout,
  onTokenRefreshed,
}: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [selectedLinkId, setSelectedLinkId] = useState<number | null>(null);
  const [days, setDays] = useState<7 | 30>(7);

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);

  const [links, setLinks] = useState<LinkItem[]>([]);
  const [linksLoading, setLinksLoading] = useState(false);
  const [baseUrl, setBaseUrl] = useState(window.location.origin);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const [settings, setSettings] = useState<AdminSettings | null>(null);

  // Credentials form state
  const [credCurrentPass, setCredCurrentPass] = useState('');
  const [credNewUser, setCredNewUser] = useState(username);
  const [credNewPass, setCredNewPass] = useState('');
  const [credSaving, setCredSaving] = useState(false);
  const [credError, setCredError] = useState('');
  const [credSuccess, setCredSuccess] = useState('');

  // Modals & UI feedback
  const [formModal, setFormModal] = useState<{ mode: 'create' | 'edit'; link?: LinkItem } | null>(
    null
  );
  const [qrTarget, setQrTarget] = useState<{ shortUrl: string; slug: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<LinkItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [analyticsRefresh, setAnalyticsRefresh] = useState(0);

  const handleUnauthorized = useCallback(() => {
    onLogout();
  }, [onLogout]);

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    try {
      const res = await apiFetch<OverviewData>(`/api/admin/overview?days=${days}`, { token });
      setOverview(res);
      setBaseUrl(res.baseUrl || window.location.origin);
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'status' in err && (err as { status: number }).status === 401) {
        handleUnauthorized();
      }
    } finally {
      setOverviewLoading(false);
    }
  }, [days, token, handleUnauthorized]);

  const loadLinks = useCallback(async () => {
    setLinksLoading(true);
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (statusFilter !== 'all') params.set('status', statusFilter);
      const res = await apiFetch<{ baseUrl: string; links: LinkItem[] }>(
        `/api/admin/links?${params.toString()}`,
        { token }
      );
      setLinks(res.links);
      setBaseUrl(res.baseUrl || window.location.origin);
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'status' in err && (err as { status: number }).status === 401) {
        handleUnauthorized();
      }
    } finally {
      setLinksLoading(false);
    }
  }, [searchQuery, statusFilter, token, handleUnauthorized]);

  const loadSettings = useCallback(async () => {
    try {
      const res = await apiFetch<AdminSettings>('/api/admin/settings', { token });
      setSettings(res);
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'status' in err && (err as { status: number }).status === 401) {
        handleUnauthorized();
      }
    }
  }, [token, handleUnauthorized]);

  useEffect(() => {
    if (tab === 'overview' && selectedLinkId === null) {
      loadOverview();
    }
  }, [tab, selectedLinkId, loadOverview]);

  useEffect(() => {
    if (tab === 'links' && selectedLinkId === null) {
      loadLinks();
    }
  }, [tab, selectedLinkId, loadLinks]);

  useEffect(() => {
    if (tab === 'settings') {
      loadSettings();
    }
  }, [tab, loadSettings]);

  const handleCopy = async (text: string, key: string) => {
    const ok = await copyText(text);
    if (ok) {
      setCopiedId(key);
      window.setTimeout(() => setCopiedId(null), 1600);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/admin/links/${deleteTarget.id}`, {
        method: 'DELETE',
        token,
      });
      setDeleteTarget(null);
      if (selectedLinkId === deleteTarget.id) {
        setSelectedLinkId(null);
      }
      loadLinks();
      loadOverview();
    } finally {
      setDeleting(false);
    }
  };

  const handleUpdateCredentials = async (e: FormEvent) => {
    e.preventDefault();
    setCredError('');
    setCredSuccess('');
    setCredSaving(true);
    try {
      const res = await apiFetch<{ ok: boolean; username: string; token: string }>(
        '/api/admin/credentials',
        {
          method: 'PUT',
          token,
          body: {
            currentPassword: credCurrentPass,
            username: credNewUser,
            newPassword: credNewPass,
          },
        }
      );
      onTokenRefreshed(res.token, res.username);
      setCredCurrentPass('');
      setCredNewPass('');
      setCredSuccess('Admin bilgileri güncellendi.');
    } catch (err) {
      setCredError(err instanceof Error ? err.message : 'Güncellenemedi.');
    } finally {
      setCredSaving(false);
    }
  };

  const handleSwitchTab = (nextTab: AdminTab) => {
    setSelectedLinkId(null);
    setTab(nextTab);
  };

  const coolifyEnvBlock = `PORT=3000
DATA_DIR=/app/data
ADMIN_USERNAME=kemalsahincom
ADMIN_PASSWORD=guclu_sifrenizi_buraya_yazin`;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="border-b border-slate-200/90 bg-white">
        <div className="mx-auto flex h-16 max-w-[1320px] items-center justify-between gap-8 px-6">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              handleSwitchTab('overview');
            }}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Kısalt
          </a>

          <nav className="flex items-center gap-6 overflow-x-auto text-sm font-medium">
            {(
              [
                ['overview', 'Genel Bakış'],
                ['links', 'Linkler'],
                ['coolify', 'Coolify'],
                ['settings', 'Ayarlar'],
              ] as Array<[AdminTab, string]>
            ).map(([key, label]) => {
              const active = tab === key && selectedLinkId === null;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleSwitchTab(key)}
                  className={`relative py-5 transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'text-slate-900' : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {label}
                  {active && (
                    <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#2563EB]" />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setFormModal({ mode: 'create' })}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8] whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              Yeni Link
            </button>
          </div>
        </div>
      </header>

      {/* Quiet Workspace Subbar */}
      <div className="border-b border-slate-200/70 bg-white/60">
        <div className="mx-auto flex max-w-[1320px] items-center justify-between gap-4 px-6 py-2.5 text-xs text-slate-500">
          <div className="flex items-center gap-2 truncate">
            <span className="font-medium text-slate-700">Yönetim Paneli</span>
            <span aria-hidden="true">/</span>
            <span>
              {selectedLinkId !== null
                ? 'Link Analizi'
                : tab === 'overview'
                ? 'Genel Bakış'
                : tab === 'links'
                ? 'Tüm Linkler'
                : tab === 'coolify'
                ? 'Coolify Kurulum'
                : 'Ayarlar'}
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className="font-mono text-slate-600">{username}</span>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={onLogout}
              className="font-medium text-slate-600 transition-colors hover:text-[#DC2626] whitespace-nowrap"
            >
              Çıkış Yap
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="mx-auto max-w-[1320px] px-6 py-7">
        {selectedLinkId !== null ? (
          <LinkAnalyticsView
            linkId={selectedLinkId}
            token={token}
            onBack={() => setSelectedLinkId(null)}
            onEditLink={(link) => setFormModal({ mode: 'edit', link })}
            onUnauthorized={handleUnauthorized}
            refreshTrigger={analyticsRefresh}
          />
        ) : tab === 'overview' ? (
          <div className="space-y-5">
            {/* Primary Focal Anchor: Instant Paste-to-Shorten + In-Place Customization Bento Card */}
            <InstantShortenerCard
              token={token}
              baseUrl={baseUrl}
              onChanged={() => {
                loadOverview();
                loadLinks();
              }}
              onOpenQr={(shortUrl, slug) => setQrTarget({ shortUrl, slug })}
              onOpenAnalytics={(linkId) => setSelectedLinkId(linkId)}
              onUnauthorized={handleUnauthorized}
            />

            {/* Bento KPI Row */}
            <div className="grid grid-cols-2 gap-5 lg:grid-cols-4">
              <div className="rounded-2xl border border-slate-200/90 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">Toplam Tıklama</p>
                <p className="mt-2 font-mono text-3xl font-semibold text-slate-900 tabular-nums">
                  {overviewLoading && !overview
                    ? '—'
                    : (overview?.kpis.totalClicks ?? 0).toLocaleString('tr-TR')}
                </p>
                <p className="mt-1 text-xs text-slate-400 tabular-nums">
                  Son {days} günde {(overview?.kpis.uniqueVisitorsPeriod ?? 0).toLocaleString('tr-TR')} tekil IP
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200/90 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">Son 24 Saat</p>
                <p className="mt-2 font-mono text-3xl font-semibold text-[#2563EB] tabular-nums">
                  {overviewLoading && !overview
                    ? '—'
                    : (overview?.kpis.clicksLast24h ?? 0).toLocaleString('tr-TR')}
                </p>
                <p className="mt-1 text-xs text-slate-400">Canlı yönlendirme trafiği</p>
              </div>

              <div className="rounded-2xl border border-slate-200/90 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">Aktif Linkler</p>
                <p className="mt-2 font-mono text-3xl font-semibold text-slate-900 tabular-nums">
                  {overviewLoading && !overview
                    ? '—'
                    : (overview?.kpis.activeLinks ?? 0).toLocaleString('tr-TR')}
                </p>
                <p className="mt-1 text-xs text-slate-400 tabular-nums">
                  Toplam {(overview?.kpis.totalLinks ?? 0).toLocaleString('tr-TR')} linkten
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200/90 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">Şifre Korumalı</p>
                <p className="mt-2 font-mono text-3xl font-semibold text-slate-900 tabular-nums">
                  {overviewLoading && !overview
                    ? '—'
                    : (overview?.kpis.protectedLinks ?? 0).toLocaleString('tr-TR')}
                </p>
                <p className="mt-1 text-xs text-slate-400">Korumalı kısa bağlantılar</p>
              </div>
            </div>

            {/* Bento Row 2: Click Trend + Device Breakdown */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="rounded-2xl border border-slate-200/90 bg-white p-6 lg:col-span-8">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">Tıklama Grafiği</h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Tüm kısa linklerinizin günlük ziyaretçi hareketi
                    </p>
                  </div>
                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => setDays(7)}
                      className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                        days === 7
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      7 Gün
                    </button>
                    <button
                      type="button"
                      onClick={() => setDays(30)}
                      className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                        days === 30
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      30 Gün
                    </button>
                  </div>
                </div>
                <div className="mt-4">
                  <TimelineChart data={overview?.timeline || []} />
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200/90 bg-white p-6 lg:col-span-4">
                <h2 className="text-sm font-semibold text-slate-900">Cihaz Dağılımı</h2>
                <div className="mt-4">
                  <BreakdownList items={overview?.breakdowns.devices || []} />
                </div>
              </div>
            </div>

            {/* Bento Row 3: Referrers / Browsers / OS */}
            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              <div className="rounded-2xl border border-slate-200/90 bg-white p-6">
                <h2 className="text-sm font-semibold text-slate-900">En Çok Gelen Kaynaklar</h2>
                <div className="mt-4">
                  <BreakdownList items={overview?.breakdowns.referrers || []} />
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200/90 bg-white p-6">
                <h2 className="text-sm font-semibold text-slate-900">Tarayıcılar</h2>
                <div className="mt-4">
                  <BreakdownList items={overview?.breakdowns.browsers || []} />
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200/90 bg-white p-6">
                <h2 className="text-sm font-semibold text-slate-900">İşletim Sistemleri</h2>
                <div className="mt-4">
                  <BreakdownList items={overview?.breakdowns.operatingSystems || []} />
                </div>
              </div>
            </div>

            {/* Bento Row 4: Top Links + Recent Clicks */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="rounded-2xl border border-slate-200/90 bg-white p-6 lg:col-span-6">
                <div className="flex items-center justify-between gap-4">
                  <h2 className="text-sm font-semibold text-slate-900">En Çok Tıklanan Linkler</h2>
                  <button
                    type="button"
                    onClick={() => handleSwitchTab('links')}
                    className="text-xs font-medium text-[#2563EB] hover:underline"
                  >
                    Tümünü Gör
                  </button>
                </div>

                {!overview?.topLinks || overview.topLinks.length === 0 ? (
                  <p className="py-8 text-sm text-slate-400">
                    Henüz kısa link eklenmemiş. Yukarıdaki alana bir link yapıştırarak başlayın.
                  </p>
                ) : (
                  <div className="mt-3 divide-y divide-slate-100">
                    {overview.topLinks.map((item) => {
                      const st = getStatusMeta(item.status);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedLinkId(item.id)}
                          className="flex w-full items-center justify-between gap-4 py-3 text-left transition-colors hover:bg-slate-50/70"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-mono text-sm font-semibold text-slate-900">
                              /{item.slug}
                            </p>
                            <p className="mt-0.5 truncate text-xs text-slate-500">
                              {item.title || item.targetUrl}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                              {item.clickCount.toLocaleString('tr-TR')}
                            </p>
                            <p className={`text-[11px] font-medium ${st.textClass}`}>{st.label}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-slate-200/90 bg-white p-6 lg:col-span-6">
                <div className="flex items-center justify-between gap-4">
                  <h2 className="text-sm font-semibold text-slate-900">Son Tıklamalar</h2>
                  <button
                    type="button"
                    onClick={loadOverview}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Yenile
                  </button>
                </div>

                {!overview?.recentClicks || overview.recentClicks.length === 0 ? (
                  <p className="py-8 text-sm text-slate-400">
                    Henüz tıklama kaydı yok. Kısa linklerinize tıklandığında burada anlık görünür.
                  </p>
                ) : (
                  <div className="mt-3 divide-y divide-slate-100">
                    {overview.recentClicks.slice(0, 6).map((click) => (
                      <div
                        key={click.id}
                        className="flex items-center justify-between gap-3 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => click.link_id && setSelectedLinkId(click.link_id)}
                              className="font-mono font-semibold text-slate-900 hover:text-[#2563EB]"
                            >
                              /{click.slug}
                            </button>
                            <span className="text-slate-300">·</span>
                            <span className="truncate text-slate-600">{click.referrer_host}</span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            {click.device_type} · {click.os} · {click.browser} · {click.ip_address}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                          {formatDateTime(click.clicked_at)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : tab === 'links' ? (
          <div className="rounded-2xl border border-slate-200/90 bg-white p-6">
            {/* Search & Segmented Status Filter */}
            <div className="flex flex-col gap-3 border-b border-slate-100 pb-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="relative w-full lg:max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Kısa ad, başlık veya hedef URL ara..."
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
                  {(
                    [
                      ['all', 'Tümü'],
                      ['active', 'Aktif'],
                      ['protected', 'Şifreli'],
                      ['expired', 'Süresi Doldu'],
                      ['limit_reached', 'Limit Doldu'],
                      ['disabled', 'Pasif'],
                    ] as Array<[StatusFilter, string]>
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setStatusFilter(val)}
                      className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        statusFilter === val
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={loadLinks}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  aria-label="Listeyi yenile"
                >
                  <RefreshCw className="h-4 w-4" />
                </button>
              </div>
            </div>

            {linksLoading && links.length === 0 ? (
              <div className="mt-4 space-y-3 animate-pulse">
                <div className="h-14 rounded-lg bg-slate-100" />
                <div className="h-14 rounded-lg bg-slate-100" />
                <div className="h-14 rounded-lg bg-slate-100" />
              </div>
            ) : links.length === 0 ? (
              <div className="py-14 text-center">
                <p className="text-sm font-medium text-slate-900">Kayıtlı link bulunamadı</p>
                <p className="mt-1 text-sm text-slate-500">
                  {searchQuery || statusFilter !== 'all'
                    ? 'Filtreleri temizleyerek tüm linkleri görebilirsiniz.'
                    : 'İlk özel kısa linkinizi oluşturup tıklama analizini başlatın.'}
                </p>
                <button
                  type="button"
                  onClick={() => setFormModal({ mode: 'create' })}
                  className="mt-4 inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 text-sm font-medium text-white hover:bg-[#1D4ED8]"
                >
                  <Plus className="h-4 w-4" />
                  Yeni Link Oluştur
                </button>
              </div>
            ) : (
              <div className="mt-2 divide-y divide-slate-100">
                {links.map((item) => {
                  const shortUrl = `${baseUrl}/${item.slug}`;
                  const st = getStatusMeta(item.status);
                  const copyKey = `link-${item.id}`;
                  return (
                    <div
                      key={item.id}
                      className="flex flex-col gap-3 py-4 transition-colors hover:bg-slate-50/50 md:flex-row md:items-center md:justify-between"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                          <a
                            href={shortUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-sm font-semibold text-slate-900 hover:text-[#2563EB]"
                          >
                            <span>/{item.slug}</span>
                            <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
                          </a>
                          {item.title && (
                            <span className="truncate text-sm font-medium text-slate-700">
                              {item.title}
                            </span>
                          )}
                        </div>

                        <p className="mt-0.5 truncate text-xs text-slate-500" title={item.targetUrl}>
                          {item.targetUrl}
                        </p>

                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className={`font-medium ${st.textClass}`}>{st.label}</span>
                          {item.hasPassword && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#D97706]">Şifreli</span>
                            </>
                          )}
                          {item.expiresAt && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Son: {formatShortDate(item.expiresAt)}</span>
                            </>
                          )}
                          {item.maxClicks !== null && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">
                                Limit: {item.clickCount}/{item.maxClicks}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{formatShortDate(item.createdAt)}</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-4 md:justify-end shrink-0">
                        <div className="text-left md:text-right">
                          <p className="font-mono text-base font-semibold text-slate-900 tabular-nums">
                            {item.clickCount.toLocaleString('tr-TR')}
                          </p>
                          <p className="text-[11px] text-slate-400">tıklama</p>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleCopy(shortUrl, copyKey)}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                            title="Kısa linki kopyala"
                          >
                            {copiedId === copyKey ? (
                              <Check className="h-3.5 w-3.5 text-[#16A34A]" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            <span className="hidden sm:inline">
                              {copiedId === copyKey ? 'Kopyalandı' : 'Kopyala'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setQrTarget({ shortUrl, slug: item.slug })}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                            title="QR Kodu"
                            aria-label="QR Kodu"
                          >
                            <QrCode className="h-4 w-4" />
                          </button>

                          <button
                            type="button"
                            onClick={() => setSelectedLinkId(item.id)}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#2563EB] whitespace-nowrap"
                            title="Detaylı analiz"
                          >
                            <BarChart3 className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Analiz</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setFormModal({ mode: 'edit', link: item })}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                            title="Düzenle"
                            aria-label="Linki düzenle"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>

                          <button
                            type="button"
                            onClick={() => setDeleteTarget(item)}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-[#DC2626]"
                            title="Sil"
                            aria-label="Linki sil"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : tab === 'coolify' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="rounded-2xl border border-slate-200/90 bg-white p-6 lg:col-span-7">
              <h2 className="text-base font-semibold text-slate-900">
                Coolify Üzerinden Public GitHub Repo Kurulumu
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Harici veritabanı kurmanıza gerek yok. SQLite veritabanı tek dosya halinde kalıcı
                diskte saklanır ve çok düşük RAM ile çalışır.
              </p>

              <ol className="mt-5 divide-y divide-slate-100 text-sm text-slate-700">
                <li className="py-3.5">
                  <p className="font-semibold text-slate-900">01. Projeyi GitHub Public Repo’ya Yükleyin</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    Kök dizinde hazır bulunan <span className="font-mono text-slate-700">Dockerfile</span> ve{' '}
                    <span className="font-mono text-slate-700">docker-compose.yml</span> dosyalarıyla repoyu yayınlayın.
                  </p>
                </li>
                <li className="py-3.5">
                  <p className="font-semibold text-slate-900">02. Coolify’da Yeni Kaynak Ekleyin</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    New Resource → Public Repository seçin, repo adresinizi girin ve Build Pack olarak{' '}
                    <span className="font-mono text-slate-700">Dockerfile</span> seçin. Port:{' '}
                    <span className="font-mono text-slate-700">3000</span>.
                  </p>
                </li>
                <li className="py-3.5">
                  <p className="font-semibold text-slate-900">03. Kalıcı Disk (Persistent Storage) Bağlayın</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    Storages sekmesinde container hedef yolu olarak{' '}
                    <span className="font-mono text-slate-700">/app/data</span> ekleyin. Böylece
                    yeni deploylarda tüm linkler ve tıklama istatistikleri korunur.
                  </p>
                </li>
                <li className="py-3.5">
                  <p className="font-semibold text-slate-900">04. Environment Variables Ekleyin ve Deploy Edin</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    Sağdaki ortam değişkenlerini Coolify’a yapıştırın, alan adınızı tanımlayın ve
                    Deploy butonuna basın. Healthcheck adresi:{' '}
                    <span className="font-mono text-slate-700">/api/health</span>.
                  </p>
                </li>
              </ol>
            </div>

            <div className="space-y-5 lg:col-span-5">
              <div className="rounded-2xl border border-slate-200/90 bg-white p-6">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">Coolify Ortam Değişkenleri</h3>
                  <button
                    type="button"
                    onClick={() => handleCopy(coolifyEnvBlock, 'coolify-env')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline"
                  >
                    {copiedId === 'coolify-env' ? 'Kopyalandı' : 'Kopyala'}
                  </button>
                </div>
                <pre className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800">
                  {coolifyEnvBlock}
                </pre>
                <p className="mt-3 text-xs leading-relaxed text-slate-500">
                  Şifreyi kaynak koduna değil Coolify Environment Variables alanına yazarak public
                  GitHub reponuzda gizliliğinizi korursunuz.
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200/90 bg-white p-6">
                <h3 className="text-sm font-semibold text-slate-900">Teknik Özet</h3>
                <div className="mt-3 divide-y divide-slate-100 text-xs">
                  <div className="flex items-center justify-between py-2">
                    <span className="text-slate-500">Uygulama Portu</span>
                    <span className="font-mono font-medium text-slate-900">3000</span>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <span className="text-slate-500">Veritabanı Yolu</span>
                    <span className="font-mono font-medium text-slate-900">/app/data/kisalt.sqlite</span>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <span className="text-slate-500">Healthcheck</span>
                    <span className="font-mono font-medium text-slate-900">GET /api/health</span>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <span className="text-slate-500">Ülke Tespiti</span>
                    <span className="font-mono font-medium text-slate-900">CF-IPCountry / Proxy</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="rounded-2xl border border-slate-200/90 bg-white p-6 lg:col-span-6">
              <h2 className="text-base font-semibold text-slate-900">Erişim Politikası</h2>
              <p className="mt-1 text-sm leading-relaxed text-slate-500">
                Yeni kısa link oluşturma, düzenleme, silme ve analiz görüntüleme işlemleri yalnızca
                oturum açmış admin kullanıcısına açıktır.
              </p>

              <div className="mt-5 divide-y divide-slate-100 border-t border-slate-100 text-xs">
                <div className="flex items-center justify-between py-3">
                  <span className="text-slate-500">Link Oluşturma</span>
                  <span className="font-medium text-slate-900">Yalnızca Admin</span>
                </div>
                <div className="flex items-center justify-between py-3">
                  <span className="text-slate-500">Kısa Link Yönlendirme</span>
                  <span className="font-medium text-slate-900">Kısıtlara Göre Açık</span>
                </div>
                <div className="flex items-center justify-between py-3">
                  <span className="text-slate-500">Aktif Alan Adı</span>
                  <span className="font-mono text-slate-700">{settings?.baseUrl || baseUrl}</span>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/90 bg-white p-6 lg:col-span-6">
              <h2 className="text-base font-semibold text-slate-900">Admin Bilgileri</h2>
              {settings?.envConfigured ? (
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  Admin kullanıcı adı ve şifresi şu anda sunucu ortam değişkenlerinden (
                  <span className="font-mono text-xs text-slate-800">ADMIN_USERNAME</span> ve{' '}
                  <span className="font-mono text-xs text-slate-800">ADMIN_PASSWORD</span>)
                  okunuyor. Değiştirmek için Coolify ortam değişkenlerini güncelleyin.
                </p>
              ) : (
                <form onSubmit={handleUpdateCredentials} className="mt-4 space-y-3.5">
                  {credError && (
                    <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-[#DC2626]">
                      {credError}
                    </div>
                  )}
                  {credSuccess && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-[#16A34A]">
                      {credSuccess}
                    </div>
                  )}

                  <div>
                    <label htmlFor="cred-cur" className="block text-xs font-medium text-slate-600">
                      Mevcut Şifre
                    </label>
                    <input
                      id="cred-cur"
                      type="password"
                      required
                      value={credCurrentPass}
                      onChange={(e) => setCredCurrentPass(e.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="cred-user" className="block text-xs font-medium text-slate-600">
                      Kullanıcı Adı
                    </label>
                    <input
                      id="cred-user"
                      type="text"
                      required
                      value={credNewUser}
                      onChange={(e) => setCredNewUser(e.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="cred-new" className="block text-xs font-medium text-slate-600">
                      Yeni Şifre
                    </label>
                    <input
                      id="cred-new"
                      type="password"
                      required
                      minLength={6}
                      value={credNewPass}
                      onChange={(e) => setCredNewPass(e.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={credSaving}
                    className="inline-flex h-10 items-center justify-center rounded-lg bg-[#0F172A] px-4 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    {credSaving ? 'Güncelleniyor...' : 'Bilgileri Güncelle'}
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Modals */}
      {formModal && (
        <LinkFormModal
          mode={formModal.mode}
          initialLink={formModal.link}
          baseUrl={baseUrl}
          token={token}
          onClose={() => setFormModal(null)}
          onSaved={() => {
            setFormModal(null);
            loadOverview();
            loadLinks();
            if (selectedLinkId !== null) {
              setAnalyticsRefresh((n) => n + 1);
            }
          }}
        />
      )}

      {qrTarget && (
        <QrModal
          shortUrl={qrTarget.shortUrl}
          slug={qrTarget.slug}
          onClose={() => setQrTarget(null)}
        />
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
          onClick={() => !deleting && setDeleteTarget(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-base font-semibold text-slate-900">Linki Sil</h2>
            <p className="mt-2 text-sm text-slate-600">
              <span className="font-mono font-semibold text-slate-900">/{deleteTarget.slug}</span>{' '}
              linki ve ona ait tüm tıklama analiz verileri kalıcı olarak silinecek.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDeleteConfirm}
                className="h-9 rounded-lg bg-[#DC2626] px-4 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
              >
                {deleting ? 'Siliniyor...' : 'Kalıcı Olarak Sil'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
