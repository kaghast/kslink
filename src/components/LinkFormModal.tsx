import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { LinkItem } from '../types';
import { apiFetch, toDatetimeLocalValue } from '../lib/api';

interface LinkFormModalProps {
  mode: 'create' | 'edit';
  initialLink?: LinkItem | null;
  baseUrl: string;
  token: string;
  onClose: () => void;
  onSaved: (link: LinkItem, shortUrl: string) => void;
}

export function LinkFormModal({
  mode,
  initialLink,
  baseUrl,
  token,
  onClose,
  onSaved,
}: LinkFormModalProps) {
  const [targetUrl, setTargetUrl] = useState(initialLink?.targetUrl || '');
  const [slug, setSlug] = useState(initialLink?.slug || '');
  const [title, setTitle] = useState(initialLink?.title || '');
  const [expiresAtLocal, setExpiresAtLocal] = useState(
    toDatetimeLocalValue(initialLink?.expiresAt || null)
  );
  const [maxClicks, setMaxClicks] = useState(
    initialLink?.maxClicks !== null && initialLink?.maxClicks !== undefined
      ? String(initialLink.maxClicks)
      : ''
  );
  const [password, setPassword] = useState('');
  const [clearPassword, setClearPassword] = useState(false);
  const [isActive, setIsActive] = useState(initialLink ? initialLink.isActive : true);
  const [resetClicks, setResetClicks] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const applyExpiryPreset = (hours: number) => {
    const target = new Date(Date.now() + hours * 3600 * 1000);
    setExpiresAtLocal(toDatetimeLocalValue(target.toISOString()));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const expiresAtIso = expiresAtLocal ? new Date(expiresAtLocal).toISOString() : null;
      const maxClicksVal = maxClicks.trim() ? Number(maxClicks.trim()) : null;

      if (mode === 'create') {
        const res = await apiFetch<{ link: LinkItem; shortUrl: string }>('/api/admin/links', {
          method: 'POST',
          token,
          body: {
            targetUrl,
            slug: slug.trim() || undefined,
            title,
            expiresAt: expiresAtIso,
            maxClicks: maxClicksVal,
            password: password || undefined,
            isActive,
          },
        });
        onSaved(res.link, res.shortUrl);
      } else if (initialLink) {
        const res = await apiFetch<{ link: LinkItem; shortUrl: string }>(
          `/api/admin/links/${initialLink.id}`,
          {
            method: 'PATCH',
            token,
            body: {
              targetUrl,
              slug: slug.trim(),
              title,
              expiresAt: expiresAtIso,
              maxClicks: maxClicksVal,
              password: password || undefined,
              clearPassword,
              isActive,
              resetClicks,
            },
          }
        );
        onSaved(res.link, res.shortUrl);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kaydedilemedi.');
    } finally {
      setSubmitting(false);
    }
  };

  const displayHost = baseUrl.replace(/^https?:\/\//, '');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="link-form-title"
    >
      <div
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h2 id="link-form-title" className="text-lg font-semibold text-slate-900">
              {mode === 'create' ? 'Yeni Kısa Link Oluştur' : 'Linki Düzenle'}
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Hedef adresi, özel kısa adı ve erişim kısıtlarını belirleyin.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
            aria-label="Kapat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-[#DC2626]">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="modal-target-url" className="block text-sm font-medium text-slate-700">
              Hedef URL
            </label>
            <input
              id="modal-target-url"
              type="url"
              required
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              placeholder="https://ornek.com/uzun-sayfa-adresi"
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="modal-slug" className="block text-sm font-medium text-slate-700">
                Özel Kısa Ad {mode === 'create' && <span className="font-normal text-slate-400">(isteğe bağlı)</span>}
              </label>
              <div className="mt-1.5 flex h-10 items-center overflow-hidden rounded-lg border border-slate-200 bg-white focus-within:border-[#2563EB] focus-within:ring-2 focus-within:ring-[#2563EB]/15">
                <span className="max-w-[115px] truncate border-r border-slate-200 bg-slate-50 px-2.5 font-mono text-xs text-slate-500">
                  {displayHost}/
                </span>
                <input
                  id="modal-slug"
                  type="text"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  required={mode === 'edit'}
                  placeholder="kampanya-2026"
                  className="h-full min-w-0 flex-1 px-2.5 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="modal-title" className="block text-sm font-medium text-slate-700">
                Başlık / Not <span className="font-normal text-slate-400">(isteğe bağlı)</span>
              </label>
              <input
                id="modal-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
                placeholder="Örn: Ürün Kataloğu PDF"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="modal-expires" className="block text-sm font-medium text-slate-700">
                  Son Geçerlilik Tarihi
                </label>
                {expiresAtLocal && (
                  <button
                    type="button"
                    onClick={() => setExpiresAtLocal('')}
                    className="text-xs font-medium text-slate-500 hover:text-slate-900"
                  >
                    Temizle
                  </button>
                )}
              </div>
              <input
                id="modal-expires"
                type="datetime-local"
                value={expiresAtLocal}
                onChange={(e) => setExpiresAtLocal(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
              />
              <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-500">
                <button
                  type="button"
                  onClick={() => applyExpiryPreset(24)}
                  className="hover:text-[#2563EB] hover:underline"
                >
                  +24 Saat
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => applyExpiryPreset(24 * 7)}
                  className="hover:text-[#2563EB] hover:underline"
                >
                  +7 Gün
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => applyExpiryPreset(24 * 30)}
                  className="hover:text-[#2563EB] hover:underline"
                >
                  +30 Gün
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="modal-max-clicks" className="block text-sm font-medium text-slate-700">
                Maks. Tıklama / İndirme
              </label>
              <input
                id="modal-max-clicks"
                type="number"
                min={1}
                max={10000000}
                value={maxClicks}
                onChange={(e) => setMaxClicks(e.target.value)}
                placeholder="Sınırsız"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15 tabular-nums"
              />
              <p className="mt-1.5 text-xs text-slate-400">
                Boş bırakılırsa tıklama limiti uygulanmaz.
              </p>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="modal-password" className="block text-sm font-medium text-slate-700">
                Şifre Koruması
              </label>
              {mode === 'edit' && initialLink?.hasPassword && !clearPassword && (
                <button
                  type="button"
                  onClick={() => {
                    setClearPassword(true);
                    setPassword('');
                  }}
                  className="text-xs font-medium text-[#DC2626] hover:underline"
                >
                  Mevcut Şifreyi Kaldır
                </button>
              )}
              {mode === 'edit' && clearPassword && (
                <button
                  type="button"
                  onClick={() => setClearPassword(false)}
                  className="text-xs font-medium text-slate-500 hover:underline"
                >
                  Kaldırmayı Geri Al
                </button>
              )}
            </div>
            <input
              id="modal-password"
              type="password"
              value={password}
              disabled={clearPassword}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={
                mode === 'edit' && initialLink?.hasPassword
                  ? clearPassword
                    ? 'Kaydedildiğinde şifre kaldırılacak'
                    : 'Değiştirmek için yeni şifre girin (mevcut şifre aktif)'
                  : 'Şifre eklemek için yazın (isteğe bağlı)'
              }
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15 disabled:bg-slate-50 disabled:text-slate-400"
            />
          </div>

          <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
              />
              <span>Link aktif (yönlendirme açık)</span>
            </label>

            {mode === 'edit' && (
              <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm text-slate-600">
                <input
                  type="checkbox"
                  checked={resetClicks}
                  onChange={(e) => setResetClicks(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#DC2626] focus:ring-[#DC2626]"
                />
                <span>Tıklama verilerini sıfırla</span>
              </label>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              İptal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-10 rounded-lg bg-[#2563EB] px-5 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-50 whitespace-nowrap"
            >
              {submitting ? 'Kaydediliyor...' : mode === 'create' ? 'Kısa Link Oluştur' : 'Değişiklikleri Kaydet'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
