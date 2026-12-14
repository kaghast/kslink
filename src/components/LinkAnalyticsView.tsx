import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Copy,
  Download,
  Pencil,
  QrCode,
  Search,
} from 'lucide-react';
import type { LinkAnalyticsData, LinkItem } from '../types';
import {
  apiFetch,
  copyText,
  downloadProtectedCsv,
  formatDateTime,
  formatShortDate,
  getStatusMeta,
} from '../lib/api';
import { BreakdownList, TimelineChart } from './Charts';
import { QrModal } from './QrModal';

interface LinkAnalyticsViewProps {
  linkId: number;
  token: string;
  onBack: () => void;
  onEditLink: (link: LinkItem) => void;
  onUnauthorized: () => void;
  refreshTrigger: number;
}

export function LinkAnalyticsView({
  linkId,
  token,
  onBack,
  onEditLink,
  onUnauthorized,
  refreshTrigger,
}: LinkAnalyticsViewProps) {
  const [days, setDays] = useState<7 | 30>(7);
  const [data, setData] = useState<LinkAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [logSearch, setLogSearch] = useState('');

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<LinkAnalyticsData>(
        `/api/admin/links/${linkId}/analytics?days=${days}`,
        { token }
      );
      setData(res);
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'status' in err && (err as { status: number }).status === 401) {
        onUnauthorized();
        return;
      }
      setError(err instanceof Error ? err.message : 'Analiz verileri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [linkId, days, token, onUnauthorized]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics, refreshTrigger]);

  if (loading && !data) {
    return (
      <div className="space-y-5 animate-pulse">
        <div className="h-16 rounded-2xl border border-slate-200 bg-white" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="h-24 rounded-2xl border border-slate-200 bg-white" />
          <div className="h-24 rounded-2xl border border-slate-200 bg-white" />
          <div className="h-24 rounded-2xl border border-slate-200 bg-white" />
          <div className="h-24 rounded-2xl border border-slate-200 bg-white" />
        </div>
        <div className="h-72 rounded-2xl border border-slate-200 bg-white" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <p className="text-sm text-[#DC2626]">{error || 'Link bulunamadı.'}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" />
          Linklere Dön
        </button>
      </div>
    );
  }

  const { link, summary, timeline, breakdowns, recentClicks, baseUrl } = data;
  const shortUrl = `${baseUrl}/${link.slug}`;
  const statusMeta = getStatusMeta(link.status);

  const filteredClicks = logSearch.trim()
    ? recentClicks.filter((c) => {
        const q = logSearch.toLowerCase();
        return (
          c.ip_address.toLowerCase().includes(q) ||
          c.referrer_host.toLowerCase().includes(q) ||
          c.device_type.toLowerCase().includes(q) ||
          c.os.toLowerCase().includes(q) ||
          c.browser.toLowerCase().includes(q) ||
          c.country.toLowerCase().includes(q)
        );
      })
    : recentClicks;

  const handleCopy = async () => {
    const ok = await copyText(shortUrl);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      await downloadProtectedCsv(link.id, link.slug, token);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Link Header Bento Bar */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-slate-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Tüm Linklere Dön
            </button>

            <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <a
                href={shortUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-mono text-xl font-semibold text-slate-900 hover:text-[#2563EB]"
              >
                <span>/{link.slug}</span>
                <ArrowUpRight className="h-4 w-4 shrink-0" />
              </a>
              {link.title && <span className="text-sm font-medium text-slate-600">{link.title}</span>}
            </div>

            <p className="mt-1 truncate text-xs text-slate-500" title={link.targetUrl}>
              {link.targetUrl}
            </p>

            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className={`font-medium ${statusMeta.textClass}`}>{statusMeta.label}</span>
              <span aria-hidden="true">·</span>
              <span>{link.hasPassword ? 'Şifre korumalı' : 'Şifresiz'}</span>
              <span aria-hidden="true">·</span>
              <span>
                {link.expiresAt ? `Son tarih: ${formatShortDate(link.expiresAt)}` : 'Süresiz'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {link.maxClicks ? `Limit: ${link.clickCount}/${link.maxClicks}` : 'Limit yok'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setDays(7)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  days === 7 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                7 Gün
              </button>
              <button
                type="button"
                onClick={() => setDays(30)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  days === 30 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                30 Gün
              </button>
            </div>

            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-[#16A34A]" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Kopyalandı' : 'Kopyala'}
            </button>

            <button
              type="button"
              onClick={() => setShowQr(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <QrCode className="h-3.5 w-3.5" />
              QR
            </button>

            <button
              type="button"
              onClick={() => onEditLink(link)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Pencil className="h-3.5 w-3.5" />
              Düzenle
            </button>

            <button
              type="button"
              onClick={handleExport}
              disabled={exporting}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0F172A] px-3 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              {exporting ? 'İndiriliyor...' : 'CSV İndir'}
            </button>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-5 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Toplam Tıklama</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {summary.totalClicks.toLocaleString('tr-TR')}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Tekil Ziyaretçi (IP)</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {summary.uniqueIps.toLocaleString('tr-TR')}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Son 24 Saat</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#2563EB] tabular-nums">
            {summary.clicksLast24h.toLocaleString('tr-TR')}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Kalan Hak</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {summary.remainingClicks !== null
              ? summary.remainingClicks.toLocaleString('tr-TR')
              : 'Sınırsız'}
          </p>
        </div>
      </div>

      {/* Timeline + Referrers */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-6 lg:col-span-8">
          <h3 className="text-sm font-semibold text-slate-900">
            Günlük Tıklama Grafiği (Son {days} Gün)
          </h3>
          <div className="mt-4">
            <TimelineChart data={timeline} />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-6 lg:col-span-4">
          <h3 className="text-sm font-semibold text-slate-900">Yönlendiren Kaynaklar</h3>
          <div className="mt-4">
            <BreakdownList items={breakdowns.referrers} />
          </div>
        </div>
      </div>

      {/* Devices + OS + Browsers */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-6">
          <h3 className="text-sm font-semibold text-slate-900">Cihaz Türü</h3>
          <div className="mt-4">
            <BreakdownList items={breakdowns.devices} />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-6">
          <h3 className="text-sm font-semibold text-slate-900">İşletim Sistemi</h3>
          <div className="mt-4">
            <BreakdownList items={breakdowns.operatingSystems} />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-6">
          <h3 className="text-sm font-semibold text-slate-900">Tarayıcılar</h3>
          <div className="mt-4">
            <BreakdownList items={breakdowns.browsers} />
          </div>
        </div>
      </div>

      {/* Countries + Languages */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-6">
          <h3 className="text-sm font-semibold text-slate-900">Ülkeler</h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Cloudflare veya reverse proxy ülke başlığından otomatik algılanır.
          </p>
          <div className="mt-4">
            <BreakdownList items={breakdowns.countries} />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-6">
          <h3 className="text-sm font-semibold text-slate-900">Tarayıcı Dilleri</h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Ziyaretçilerin Accept-Language tercihine göre dağılım.
          </p>
          <div className="mt-4">
            <BreakdownList items={breakdowns.languages} />
          </div>
        </div>
      </div>

      {/* Recent Clicks Log Table */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Son Tıklama Kayıtları</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              En son 150 ziyaretçi kaydı gösterilir. Tüm kayıtlar için CSV indirebilirsiniz.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={logSearch}
              onChange={(e) => setLogSearch(e.target.value)}
              placeholder="IP, cihaz, kaynak ara..."
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none"
            />
          </div>
        </div>

        {filteredClicks.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-400">
            {recentClicks.length === 0
              ? 'Bu linke henüz tıklanmamış. Kısa linki paylaşarak analiz toplamaya başlayın.'
              : 'Arama kriterine uyan kayıt bulunamadı.'}
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 pr-4 font-medium">Tarih</th>
                  <th className="py-2.5 pr-4 font-medium">IP Adresi</th>
                  <th className="py-2.5 pr-4 font-medium">Kaynak</th>
                  <th className="py-2.5 pr-4 font-medium">Cihaz / OS</th>
                  <th className="py-2.5 pr-4 font-medium">Tarayıcı</th>
                  <th className="py-2.5 font-medium text-right">Ülke / Dil</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredClicks.map((click) => (
                  <tr key={click.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-4 font-mono text-slate-600 whitespace-nowrap tabular-nums">
                      {formatDateTime(click.clicked_at)}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-slate-700 whitespace-nowrap">
                      {click.ip_address}
                    </td>
                    <td className="max-w-[180px] truncate py-2.5 pr-4 text-slate-700">
                      {click.referrer_host}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-700 whitespace-nowrap">
                      {click.device_type} · {click.os}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-700 whitespace-nowrap">
                      {click.browser}
                    </td>
                    <td className="py-2.5 text-right font-mono text-slate-500 whitespace-nowrap">
                      {click.country} · {click.language}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showQr && <QrModal shortUrl={shortUrl} slug={link.slug} onClose={() => setShowQr(false)} />}
    </div>
  );
}
