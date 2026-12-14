import { useEffect, useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { apiFetch, formatShortDate } from '../lib/api';

interface LinkMetaResponse {
  slug: string;
  title?: string;
  status: 'active' | 'password_required' | 'expired' | 'limit_reached' | 'disabled' | 'not_found';
  expiresAt?: string | null;
  maxClicks?: number | null;
  clickCount?: number;
}

interface UnlockAndStatusViewProps {
  mode: 'unlock' | 'status';
  slug: string;
  reasonParam?: string | null;
  onNavigate: (path: string) => void;
}

export function UnlockAndStatusView({
  mode,
  slug,
  reasonParam,
  onNavigate,
}: UnlockAndStatusViewProps) {
  const [meta, setMeta] = useState<LinkMetaResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    apiFetch<LinkMetaResponse>(`/api/public/link-meta/${encodeURIComponent(slug)}`)
      .then((res) => setMeta(res))
      .catch(() => setMeta({ slug, status: 'not_found' }))
      .finally(() => setLoading(false));
  }, [slug]);

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const res = await apiFetch<{ targetUrl: string }>(
        `/api/public/unlock/${encodeURIComponent(slug)}`,
        {
          method: 'POST',
          body: { password },
        }
      );
      if (/^https?:\/\//i.test(res.targetUrl)) {
        window.location.assign(res.targetUrl);
      } else {
        setError('Geçersiz yönlendirme adresi.');
        setSubmitting(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Şifre doğrulanamadı.');
      setSubmitting(false);
    }
  };

  const effectiveStatus = meta?.status || (reasonParam as LinkMetaResponse['status']) || 'not_found';

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      <header className="border-b border-slate-200/90 bg-white">
        <div className="mx-auto flex h-16 max-w-[1240px] items-center justify-between gap-8 px-6">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Kısalt
          </a>

          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex h-10 items-center rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            Yönetim Paneli
          </button>
        </div>
      </header>

      <main className="mx-auto flex max-w-md flex-col justify-center px-6 py-20">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-7">
          {loading ? (
            <div className="space-y-3 animate-pulse">
              <div className="h-6 w-40 rounded bg-slate-100" />
              <div className="h-4 w-full rounded bg-slate-100" />
              <div className="h-10 w-full rounded-lg bg-slate-100" />
            </div>
          ) : mode === 'unlock' && effectiveStatus === 'password_required' ? (
            <>
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700">
                <Lock className="h-4 w-4" />
              </div>
              <h1 className="mt-4 text-lg font-semibold text-slate-900">
                Şifre Korumalı Bağlantı
              </h1>
              <p className="mt-1 text-sm text-slate-500">
                {meta?.title ? (
                  <>
                    <span className="font-medium text-slate-700">{meta.title}</span> bağlantısına
                    devam etmek için şifreyi girin.
                  </>
                ) : (
                  <>
                    <span className="font-mono text-slate-700">/{slug}</span> bağlantısına erişmek
                    için şifre gerekiyor.
                  </>
                )}
              </p>

              <form onSubmit={handleUnlock} className="mt-5 space-y-4">
                {error && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-[#DC2626]">
                    {error}
                  </div>
                )}

                <div>
                  <label htmlFor="unlock-pass" className="block text-sm font-medium text-slate-700">
                    Bağlantı Şifresi
                  </label>
                  <input
                    id="unlock-pass"
                    type="password"
                    required
                    autoFocus
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Şifreyi girin"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex h-10 w-full items-center justify-center rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-50"
                >
                  {submitting ? 'Doğrulanıyor...' : 'Bağlantıyı Aç'}
                </button>
              </form>
            </>
          ) : (
            <>
              <p className="font-mono text-xs text-slate-400">/{slug}</p>
              <h1 className="mt-2 text-lg font-semibold text-slate-900">
                {effectiveStatus === 'expired'
                  ? 'Bağlantının süresi dolmuş'
                  : effectiveStatus === 'limit_reached'
                  ? 'Maksimum tıklama limitine ulaşıldı'
                  : effectiveStatus === 'disabled'
                  ? 'Bu bağlantı devre dışı bırakıldı'
                  : 'Kısa bağlantı bulunamadı'}
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-slate-500">
                {effectiveStatus === 'expired' && meta?.expiresAt
                  ? `Bu bağlantı ${formatShortDate(meta.expiresAt)} tarihinde sona erdiği için artık yönlendirme yapmıyor.`
                  : effectiveStatus === 'limit_reached'
                  ? 'Belirlenen en fazla tıklama veya indirme sayısına ulaşıldığı için erişim kapatıldı.'
                  : effectiveStatus === 'disabled'
                  ? 'Yönetici tarafından geçici olarak duraklatılmış.'
                  : 'Girdiğiniz kısa adres mevcut değil veya silinmiş olabilir.'}
              </p>

              <button
                type="button"
                onClick={() => onNavigate('/')}
                className="mt-6 inline-flex h-10 items-center justify-center rounded-lg bg-[#0F172A] px-4 text-sm font-medium text-white hover:bg-slate-800"
              >
                Yönetim Paneline Git
              </button>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
