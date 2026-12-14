import { useState, type ClipboardEvent, type FormEvent } from 'react';
import {
  ArrowUpRight,
  BarChart3,
  Check,
  Copy,
  Link2,
  QrCode,
  RotateCcw,
} from 'lucide-react';
import type { LinkItem } from '../types';
import { apiFetch, copyText, toDatetimeLocalValue } from '../lib/api';

interface InstantShortenerCardProps {
  token: string;
  baseUrl: string;
  onChanged: () => void;
  onOpenQr: (shortUrl: string, slug: string) => void;
  onOpenAnalytics: (linkId: number) => void;
  onUnauthorized: () => void;
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function InstantShortenerCard({
  token,
  baseUrl,
  onChanged,
  onOpenQr,
  onOpenAnalytics,
  onUnauthorized,
}: InstantShortenerCardProps) {
  const [urlInput, setUrlInput] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  // Currently active newly-shortened link (stays fixed while customizing!)
  const [activeLink, setActiveLink] = useState<LinkItem | null>(null);
  const [shortUrl, setShortUrl] = useState('');
  const [copied, setCopied] = useState(false);

  // Customization fields for activeLink
  const [title, setTitle] = useState('');
  const [expiresAtLocal, setExpiresAtLocal] = useState('');
  const [maxClicks, setMaxClicks] = useState('');
  const [password, setPassword] = useState('');
  const [clearPassword, setClearPassword] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [editingSlug, setEditingSlug] = useState(false);
  const [customSlug, setCustomSlug] = useState('');

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState('');

  const hydrateCustomization = (link: LinkItem, fullShortUrl: string) => {
    setActiveLink(link);
    setShortUrl(fullShortUrl);
    setTitle(link.title || '');
    setExpiresAtLocal(toDatetimeLocalValue(link.expiresAt));
    setMaxClicks(link.maxClicks !== null ? String(link.maxClicks) : '');
    setPassword('');
    setClearPassword(false);
    setIsActive(link.isActive);
    setCustomSlug(link.slug);
    setEditingSlug(false);
    setSaveError('');
    setSaveSuccess('');
  };

  const createShortLinkNow = async (rawUrl: string) => {
    const trimmed = rawUrl.trim();
    if (!trimmed || creating) return;
    if (!isValidHttpUrl(trimmed)) {
      setCreateError('Geçerli bir http:// veya https:// bağlantısı girin.');
      return;
    }

    setCreateError('');
    setSaveError('');
    setSaveSuccess('');
    setCreating(true);

    try {
      const res = await apiFetch<{ link: LinkItem; shortUrl: string }>('/api/admin/links', {
        method: 'POST',
        token,
        body: { targetUrl: trimmed },
      });
      hydrateCustomization(res.link, res.shortUrl);
      onChanged();
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'status' in err && (err as { status: number }).status === 401) {
        onUnauthorized();
        return;
      }
      setCreateError(err instanceof Error ? err.message : 'Kısa link oluşturulamadı.');
    } finally {
      setCreating(false);
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').trim();
    if (!pasted) return;
    if (isValidHttpUrl(pasted)) {
      e.preventDefault();
      setUrlInput(pasted);
      createShortLinkNow(pasted);
    }
  };

  const handleManualSubmit = (e: FormEvent) => {
    e.preventDefault();
    createShortLinkNow(urlInput);
  };

  const handleSaveCustomizations = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeLink) return;

    setSaveError('');
    setSaveSuccess('');
    setSaving(true);

    try {
      const expiresAtIso = expiresAtLocal ? new Date(expiresAtLocal).toISOString() : null;
      const maxClicksVal = maxClicks.trim() ? Number(maxClicks.trim()) : null;
      const nextSlugPayload = editingSlug ? customSlug.trim() : activeLink.slug;

      const res = await apiFetch<{ link: LinkItem; shortUrl: string }>(
        `/api/admin/links/${activeLink.id}`,
        {
          method: 'PATCH',
          token,
          body: {
            targetUrl: activeLink.targetUrl,
            slug: nextSlugPayload,
            title,
            expiresAt: expiresAtIso,
            maxClicks: maxClicksVal,
            password: password || undefined,
            clearPassword,
            isActive,
          },
        }
      );

      const slugUnchanged = res.link.slug === activeLink.slug;
      hydrateCustomization(res.link, res.shortUrl);
      setSaveSuccess(
        slugUnchanged
          ? 'Özelleştirmeler kaydedildi · Kısa link değişmedi.'
          : 'Özelleştirmeler ve yeni kısa ad kaydedildi.'
      );
      onChanged();
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'status' in err && (err as { status: number }).status === 401) {
        onUnauthorized();
        return;
      }
      setSaveError(err instanceof Error ? err.message : 'Özelleştirmeler kaydedilemedi.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setUrlInput('');
    setActiveLink(null);
    setShortUrl('');
    setCreateError('');
    setSaveError('');
    setSaveSuccess('');
    setCopied(false);
  };

  const handleCopy = async () => {
    if (!shortUrl) return;
    const ok = await copyText(shortUrl);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const applyExpiryPreset = (hours: number) => {
    const target = new Date(Date.now() + hours * 3600 * 1000);
    setExpiresAtLocal(toDatetimeLocalValue(target.toISOString()));
  };

  const displayHost = baseUrl.replace(/^https?:\/\//, '');

  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Anında Link Kısalt</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Bağlantıyı yapıştırdığınız anda kısa link oluşur; kısa link değişmeden tarih, şifre ve
            limit ekleyebilirsiniz.
          </p>
        </div>

        {activeLink && (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Yeni Link Yapıştır
          </button>
        )}
      </div>

      {/* Paste / Input Bar */}
      <form onSubmit={handleManualSubmit} className="mt-4">
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Link2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="url"
              required
              value={urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                if (createError) setCreateError('');
              }}
              onPaste={handlePaste}
              placeholder="https://ornek.com/uzun-baglanti — yapıştırdığınız anda kısalır"
              className="h-11 w-full rounded-lg border border-slate-200 bg-white pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
            />
          </div>
          <button
            type="submit"
            disabled={creating || !urlInput.trim()}
            className="inline-flex h-11 items-center justify-center rounded-lg bg-[#2563EB] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {creating ? 'Kısaltılıyor...' : activeLink ? 'Yeni Kısalt' : 'Kısalt'}
          </button>
        </div>
        {createError && <p className="mt-2 text-xs font-medium text-[#DC2626]">{createError}</p>}
      </form>

      {/* Instant Generated Short Link + In-Place Customization Panel */}
      {activeLink && (
        <div className="mt-5 border-t border-slate-100 pt-5">
          {/* Generated Short Link Summary Row */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="font-medium text-[#16A34A]">Kısa link hazır</span>
                <span aria-hidden="true">·</span>
                <span>Aşağıdaki ayarlar bu kısa linki değiştirmeden günceller</span>
              </div>
              <a
                href={shortUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-flex max-w-full items-center gap-1.5 font-mono text-lg font-semibold text-slate-900 hover:text-[#2563EB]"
              >
                <span className="truncate">{shortUrl.replace(/^https?:\/\//, '')}</span>
                <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-400" />
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0F172A] px-3.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Kopyalandı' : 'Kopyala'}
              </button>
              <button
                type="button"
                onClick={() => onOpenQr(shortUrl, activeLink.slug)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <QrCode className="h-3.5 w-3.5" />
                QR
              </button>
              <button
                type="button"
                onClick={() => onOpenAnalytics(activeLink.id)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <BarChart3 className="h-3.5 w-3.5" />
                Analiz
              </button>
            </div>
          </div>

          {/* Inline Customization Form (PATCH /api/admin/links/:id) */}
          <form onSubmit={handleSaveCustomizations} className="mt-5 border-t border-slate-100 pt-5">
            {saveError && (
              <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-[#DC2626]">
                {saveError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label htmlFor="inst-title" className="block text-xs font-medium text-slate-600">
                  Başlık / Not
                </label>
                <input
                  id="inst-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={120}
                  placeholder="Örn: Ürün Kataloğu"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="inst-expires" className="block text-xs font-medium text-slate-600">
                    Son Geçerlilik Tarihi
                  </label>
                  {expiresAtLocal && (
                    <button
                      type="button"
                      onClick={() => setExpiresAtLocal('')}
                      className="text-[11px] font-medium text-slate-500 hover:text-slate-900"
                    >
                      Temizle
                    </button>
                  )}
                </div>
                <input
                  id="inst-expires"
                  type="datetime-local"
                  value={expiresAtLocal}
                  onChange={(e) => setExpiresAtLocal(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-900 focus:border-[#2563EB] focus:outline-none"
                />
                <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500">
                  <button
                    type="button"
                    onClick={() => applyExpiryPreset(24)}
                    className="hover:text-[#2563EB] hover:underline"
                  >
                    +24s
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => applyExpiryPreset(24 * 7)}
                    className="hover:text-[#2563EB] hover:underline"
                  >
                    +7g
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => applyExpiryPreset(24 * 30)}
                    className="hover:text-[#2563EB] hover:underline"
                  >
                    +30g
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="inst-password" className="block text-xs font-medium text-slate-600">
                    Şifre Koruması
                  </label>
                  {activeLink.hasPassword && !clearPassword && (
                    <button
                      type="button"
                      onClick={() => {
                        setClearPassword(true);
                        setPassword('');
                      }}
                      className="text-[11px] font-medium text-[#DC2626] hover:underline"
                    >
                      Kaldır
                    </button>
                  )}
                  {activeLink.hasPassword && clearPassword && (
                    <button
                      type="button"
                      onClick={() => setClearPassword(false)}
                      className="text-[11px] font-medium text-slate-500 hover:underline"
                    >
                      Geri Al
                    </button>
                  )}
                </div>
                <input
                  id="inst-password"
                  type="password"
                  disabled={clearPassword}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    activeLink.hasPassword
                      ? clearPassword
                        ? 'Şifre kaldırılacak'
                        : 'Şifre aktif (değiştirmek için yazın)'
                      : 'Şifre ekle (isteğe bağlı)'
                  }
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
                />
              </div>

              <div>
                <label htmlFor="inst-max" className="block text-xs font-medium text-slate-600">
                  Maks. Tıklama / İndirme
                </label>
                <input
                  id="inst-max"
                  type="number"
                  min={1}
                  max={10000000}
                  value={maxClicks}
                  onChange={(e) => setMaxClicks(e.target.value)}
                  placeholder="Sınırsız"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none tabular-nums"
                />
              </div>
            </div>

            {/* Bottom Controls: Optional Slug Rename + Active Toggle + Save */}
            <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                  />
                  <span>Aktif</span>
                </label>

                {!editingSlug ? (
                  <button
                    type="button"
                    onClick={() => setEditingSlug(true)}
                    className="font-medium text-slate-500 transition-colors hover:text-[#2563EB]"
                  >
                    Özel kısa ad belirle (<span className="font-mono">/{activeLink.slug}</span>)
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <div className="flex h-8 items-center overflow-hidden rounded-lg border border-slate-200 bg-white focus-within:border-[#2563EB]">
                      <span className="max-w-[110px] truncate border-r border-slate-200 bg-slate-50 px-2 font-mono text-[11px] text-slate-500">
                        {displayHost}/
                      </span>
                      <input
                        type="text"
                        value={customSlug}
                        onChange={(e) => setCustomSlug(e.target.value)}
                        className="h-full w-32 px-2 font-mono text-xs text-slate-900 focus:outline-none"
                        placeholder="ozel-ad"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCustomSlug(activeLink.slug);
                        setEditingSlug(false);
                      }}
                      className="text-slate-500 hover:text-slate-900"
                    >
                      Vazgeç
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-3">
                {saveSuccess && (
                  <span className="text-xs font-medium text-[#16A34A]">{saveSuccess}</span>
                )}
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex h-9 items-center justify-center rounded-lg bg-[#2563EB] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-50 whitespace-nowrap"
                >
                  {saving ? 'Kaydediliyor...' : 'Özelleştirmeleri Kaydet'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
