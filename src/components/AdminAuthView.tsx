import { useState, type FormEvent } from 'react';
import type { AuthStatus } from '../types';
import { apiFetch } from '../lib/api';

interface AdminAuthViewProps {
  authStatus: AuthStatus;
  onAuthenticated: (token: string, username: string) => void;
}

export function AdminAuthView({ authStatus, onAuthenticated }: AdminAuthViewProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const isSetup = authStatus.needsSetup;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (isSetup && password !== confirmPassword) {
      setError('Girdiğiniz şifreler eşleşmiyor.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = isSetup ? '/api/admin/setup' : '/api/admin/login';
      const res = await apiFetch<{ token: string; username: string }>(endpoint, {
        method: 'POST',
        body: { username, password },
      });
      onAuthenticated(res.token, res.username);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Giriş yapılamadı.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      <header className="border-b border-slate-200/90 bg-white">
        <div className="mx-auto flex h-16 max-w-[1240px] items-center justify-between gap-8 px-6">
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Kısalt
          </span>
        </div>
      </header>

      <main className="mx-auto flex max-w-md flex-col justify-center px-6 py-16">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-7">
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            {isSetup ? 'İlk Kurulum: Admin Hesabı' : 'Yönetim Paneli Girişi'}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
            {isSetup
              ? 'Ortam değişkeni tanımlı olmadığı için tek seferlik admin şifrenizi belirleyin. Coolify kurulumunda ADMIN_PASSWORD değişkeni ile de yönetebilirsiniz.'
              : 'Kısa link oluşturmak ve ziyaretçi analizlerini yönetmek için admin hesabınızla giriş yapın.'}
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-[#DC2626]">
                {error}
              </div>
            )}

            <div>
              <label htmlFor="admin-user" className="block text-sm font-medium text-slate-700">
                Kullanıcı Adı
              </label>
              <input
                id="admin-user"
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Kullanıcı adınızı girin"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
              />
            </div>

            <div>
              <label htmlFor="admin-pass" className="block text-sm font-medium text-slate-700">
                Şifre
              </label>
              <input
                id="admin-pass"
                type="password"
                required
                autoComplete={isSetup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isSetup ? 'En az 6 karakter' : '••••••••'}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
              />
            </div>

            {isSetup && (
              <div>
                <label
                  htmlFor="admin-pass-confirm"
                  className="block text-sm font-medium text-slate-700"
                >
                  Şifre Tekrar
                </label>
                <input
                  id="admin-pass-confirm"
                  type="password"
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Şifreyi tekrar girin"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="mt-2 inline-flex h-10 w-full items-center justify-center rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-50"
            >
              {submitting
                ? 'İşleniyor...'
                : isSetup
                ? 'Admin Hesabını Oluştur ve Gir'
                : 'Giriş Yap'}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
